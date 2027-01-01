import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { DocSelectionPointType, DocSelectionUpdateMode, docTextPoint, isDocTextSelection, type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { type DocRenderLayoutState } from '@searsuite/sear-assembly-core';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { SearError } from '@searsuite/sear-foundation-error';

import { DocNavigationGranularity } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';

import { SelectAllDocCommand, SelectDocTextUnitCommand, UpdateDocSelectionGestureCommand, ClearDocSelectionCommand } from '@searsuite/sear-assembly-doc';
import { RichTextSelectionNode, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { dragEdgeDelta, PointerPlugin, type PointerInput } from '@searsuite/sear-render-cursor';
import { type DocInteractionRuntime } from '../../DocInteractionRuntime';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import {
  DocView,
  type DocKeyboardHandlerRegistrationContext,
  type DocViewRuntime,
  type DocViewSetupContext,
} from '../../DocViewContracts';

import { ScrollDocViewportToCommand } from '../../DocViewportCommands';
import { DocSelectionViewKey } from '../../DocViewKeys';
import { readDocBlockMoveProjection } from '../blockInteraction/DocBlockMovePreview';

enum SelectionPointerPhase {
  Start = 'start',
  Move = 'move',
  End = 'end',
  Cancel = 'cancel',
  Flush = 'flush',
  DismissContextMenu = 'dismiss-context-menu',
}
const handleSelectionPointer = defineDocCommand<
  | { readonly phase: SelectionPointerPhase.Start | SelectionPointerPhase.Move; readonly pointer: PointerInput }
  | { readonly phase: SelectionPointerPhase.End | SelectionPointerPhase.Cancel | SelectionPointerPhase.Flush | SelectionPointerPhase.DismissContextMenu }
>('doc.selection.pointer');

/** Owns document selection commands, select-all shortcut, and pointer drag selection. */
@Injectable()
export class DocSelectionView extends DocView {
  /** DI token for resolving DocSelectionView. */
  public static readonly symbol = Symbol.for('DocSelectionView');

  #runtime: DocViewRuntime | null = null;
  #inputBindings: DocInputBindingRegistry | undefined;
  #interaction: DocInteractionRuntime | null = null;
  #pointerSelecting = false;
  #anchor: DocSelectionPoint | undefined;
  #pendingAdd = false;
  #containerGesture = false;
  #contextMenuPending = false;
  #disposePointerCapture: (() => void) | null = null;
  #pendingPointerMove: PointerInput | null = null;
  #dragPointer: PointerInput | null = null;
  #disposers: (() => void)[] = [];

  public constructor() {
    super(DocSelectionViewKey);
  }
  public render(): Node<NodeProperties>[] | null {
    const runtime = this.#runtime;
    const layout = runtime?.layout.core.getDocRenderLayoutState();
    if (!layout || !runtime || readDocBlockMoveProjection(runtime.queries)) return null;
    const scroll = runtime.scroll.manager.getState();
    return [
      new RichTextSelectionNode({
        nodeKey: `${this.key.key}:selection`,
        rect: createVisibleWorldRect(layout),
        rects: runtime.layout.cursor.getSelectionRects(),
        offset: { x: -scroll.x, y: -scroll.y },
        viewportOverlay: true,
        depth: 10_010,
      }),
    ];
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#inputBindings = context.container.resolve(DocInputBindingRegistry.symbol);
    this.#interaction = context.runtime.extensions.get(DocViewRuntimeCapability.Interaction) ?? null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(handleSelectionPointer, (input) => ({
      id: handleSelectionPointer.id,
      execute: () => {
        switch (input.phase) {
          case SelectionPointerPhase.Start: this.#handlePointerStart(input.pointer); break;
          case SelectionPointerPhase.Move: this.#handlePointerMove(input.pointer); break;
          case SelectionPointerPhase.End: this.#handlePointerEnd(); break;
          case SelectionPointerPhase.Cancel: this.#cancelPointer(); break;
          case SelectionPointerPhase.Flush: this.#applyPendingPointerMove(); break;
          case SelectionPointerPhase.DismissContextMenu: this.#contextMenuPending = false; break;
        }
        return { pipeline: new Pipeline(handleSelectionPointer.id) };
      },
    }));
  }

  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers({
      onSelectAll: () => void commands.run(SelectAllDocCommand, void 0),
      onEscape: () => {
        if (this.#contextMenuPending) {
          commands.run(handleSelectionPointer, { phase: SelectionPointerPhase.DismissContextMenu });
          return true;
        }
        const state = this.#runtime?.queries.run(ReadDocSelectionQuery, undefined);
        // Escape dismisses structural or multiple selections without losing an ordinary text range.
        if (!state?.selections.length || state.selections.length === 1 && isDocTextSelection(state.selections[0])) return false;
        commands.run(ClearDocSelectionCommand, undefined);
        return true;
      },
    });
  }

  public start({ container }: DocViewSetupContext): void {
    if (!this.#interaction || this.#runtime?.events.engine.inputEnabled === false) return;
    this.#disposers.push(
      this.#requireRuntime().scroll.manager.subscribeScroll(() => {
        if (this.#pointerSelecting && this.#dragPointer)
          this.#requireRuntime().input.drag.requestFrame(this.key.key);
      }),
      container.resolve<PointerPlugin>(PointerPlugin.symbol).registerInput({
        key: this.key.key,
        priority: 0,
        kind: ['down', 'move', 'up'],
        handle: (pointer) => {
          if (pointer.kind === 'up') {
            this.#dispatchEnd();
            return;
          }
          if (pointer.kind === 'move' && !this.#pointerSelecting) return;
          if (pointer.kind === 'down' && pointer.button !== undefined && pointer.button !== 0 && pointer.button !== 2) return;
          this.#requireRuntime().commands.run(handleSelectionPointer, {
            phase: pointer.kind === 'down' ? SelectionPointerPhase.Start : SelectionPointerPhase.Move,
            pointer,
          });
          return true;
        },
      }),
    );
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#pointerSelecting = false;
    this.#anchor = undefined;
    this.#cancelScheduledPointerMove();
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = null;
    for (const dispose of this.#disposers.splice(0).reverse()) dispose();
    this.#runtime = null;
    this.#inputBindings = undefined;
    this.#interaction = null;
  }

  #dispatchEnd(phase: SelectionPointerPhase.End | SelectionPointerPhase.Cancel = SelectionPointerPhase.End): void {
    if (this.#pointerSelecting) this.#requireRuntime().commands.run(handleSelectionPointer, { phase });
  }

  #handlePointerStart(pointer: PointerInput): void {
    const runtime = this.#requireRuntime();
    if (pointer.button !== undefined && pointer.button !== 0) {
      if (pointer.button === 2) {
        this.#contextMenuPending = true;
        runtime.input.text.refocus();
      }
      return;
    }
    this.#contextMenuPending = false;
    this.#cancelScheduledPointerMove();
    const contributed = this.#inputBindings?.resolveSelectionPoint(pointer);
    const point = contributed ?? this.#point(pointer);
    this.#containerGesture = !!contributed;
    const state = runtime.queries.run(ReadDocSelectionQuery, undefined);
    const mode = pointer.shiftKey ? DocSelectionUpdateMode.Extend
      : pointer.metaKey || pointer.ctrlKey ? DocSelectionUpdateMode.Add : DocSelectionUpdateMode.Replace;
    const anchor = pointer.shiftKey ? state.primary?.anchor ?? point : point;
    if ((pointer.clickCount ?? 1) >= 2 && point.type === DocSelectionPointType.Text &&
        mode === DocSelectionUpdateMode.Replace) {
      if (this.#requireInteraction().hitsText?.(pointer) === false) {
        runtime.commands.run(ClearDocSelectionCommand, undefined);
        return;
      }
      runtime.commands.run(SelectDocTextUnitCommand, {
        position: point,
        granularity: pointer.clickCount! >= 3 ? DocNavigationGranularity.Paragraph : DocNavigationGranularity.Word,
      });
    } else if (mode !== DocSelectionUpdateMode.Add) {
      runtime.commands.run(UpdateDocSelectionGestureCommand, { anchor, head: point, mode });
    }
    this.#pendingAdd = mode === DocSelectionUpdateMode.Add;
    this.#pointerSelecting = true;
    this.#anchor = anchor;
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = runtime.input.drag.start({
      owner: this.key.key,
      onFrame: () => runtime.commands.run(handleSelectionPointer, { phase: SelectionPointerPhase.Flush }),
      onRelease: () => this.#dispatchEnd(),
      onCancel: () => this.#dispatchEnd(SelectionPointerPhase.Cancel),
    });
    runtime.input.text.refocus();
  }

  #handlePointerMove(pointer: PointerInput): void {
    if (!this.#pointerSelecting) return;
    this.#dragPointer = this.#pendingPointerMove = pointer;
    if (this.#containerGesture || this.#inputBindings?.resolveSelectionPoint(pointer)) {
      this.#flushScheduledPointerMove();
      return;
    }
    this.#requireRuntime().input.drag.requestFrame(this.key.key);
  }

  #applyPendingPointerMove(): void {
    const pointer = this.#pendingPointerMove ?? this.#dragPointer;
    this.#pendingPointerMove = null;
    if (!this.#pointerSelecting || !pointer) return;
    const runtime = this.#requireRuntime();
    const scale = runtime.render.context.getViewScale();
    const scroll = runtime.scroll.manager;
    const delta = dragEdgeDelta(pointer.position.y, 0, scroll.getShape()[1] * scale) / scale;
    if (delta && this.#dragPointer && !this.#containerGesture) {
      const { x, y } = scroll.getState();
      const next = Math.max(0, Math.min(scroll.getContentBoundary()[1], y + delta));
      if (next !== y) runtime.commands.run(ScrollDocViewportToCommand, { x, y: next });
    }
    const head = this.#point(pointer);
    if (this.#anchor) runtime.commands.run(UpdateDocSelectionGestureCommand, {
      anchor: this.#anchor, head, mode: this.#pendingAdd ? DocSelectionUpdateMode.Add : DocSelectionUpdateMode.Extend,
    });
    this.#pendingAdd = false;
    this.#anchor = runtime.queries.run(ReadDocSelectionQuery, undefined).primary?.anchor ?? this.#anchor;

  }

  #handlePointerEnd(): void {
    // Resolve one final time against the current viewport, including a wheel scroll since the last move.
    this.#pendingPointerMove ??= this.#dragPointer;
    this.#dragPointer = null;
    this.#flushScheduledPointerMove();
    if (this.#pendingAdd && this.#anchor) this.#requireRuntime().commands.run(UpdateDocSelectionGestureCommand, {
      anchor: this.#anchor, head: this.#anchor, mode: DocSelectionUpdateMode.Toggle,
    });
    this.#pendingAdd = false;
    this.#pointerSelecting = false;
    this.#anchor = undefined;
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = null;
  }

  #cancelPointer(): void {
    this.#cancelScheduledPointerMove();
    this.#pendingAdd = false;
    this.#pointerSelecting = false;
    this.#anchor = undefined;
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = null;
  }

  #point(pointer: PointerInput): DocSelectionPoint {
    return this.#inputBindings?.resolveSelectionPoint(pointer) ??
      docTextPoint(this.#requireInteraction().resolveCursorFromPointer(pointer));
  }

  #requireRuntime(): DocViewRuntime {
    if (!this.#runtime) throw new SearError('DocSelectionView is not configured.');
    return this.#runtime;
  }

  #requireInteraction(): DocInteractionRuntime {
    if (!this.#interaction) throw new SearError('DocSelectionView has no interaction runtime.');
    return this.#interaction;
  }

  #flushScheduledPointerMove(): void {
    this.#requireRuntime().input.drag.cancelFrame(this.key.key);
    this.#applyPendingPointerMove();
  }

  #cancelScheduledPointerMove(): void {
    this.#dragPointer = null;
    this.#runtime?.input.drag.cancelFrame(this.key.key);
    this.#pendingPointerMove = null;
  }
}

function createVisibleWorldRect(layout: DocRenderLayoutState) {
  return {
    x: layout.scroll.x,
    y: layout.scroll.y,
    width: layout.viewport.width,
    height: layout.viewport.height,
  };
}
