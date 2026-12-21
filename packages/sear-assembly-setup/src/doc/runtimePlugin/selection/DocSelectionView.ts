import { DocSelectionPointType, DocSelectionUpdateMode, docTextPoint, isDocTextSelection, type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { type DocRenderLayoutState } from '@searsuite/sear-assembly-core';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { SearError } from '@searsuite/sear-foundation-error';

import { DocNavigationGranularity } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';

import { SelectAllDocCommand, SelectDocTextUnitCommand, UpdateDocSelectionGestureCommand, ClearDocSelectionCommand } from '@searsuite/sear-assembly-doc';
import { RichTextSelectionNode, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { type DocInteractionRuntime, type DocPointerInput } from '../../DocInteractionRuntime';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import {
  DocView,
  type DocKeyboardHandlerRegistrationContext,
  type DocViewRuntime,
  type DocViewSetupContext,
} from '../../DocViewContracts';

import { DocSelectionViewKey } from '../../DocViewKeys';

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
  #pendingPointerMove: DocPointerInput | null = null;
  #pointerMoveFrame: number | null = null;
  #disposers: (() => void)[] = [];

  public constructor() {
    super(DocSelectionViewKey);
  }
  public render(): Node<NodeProperties>[] | null {
    const layout = this.#runtime?.layout.core.getDocRenderLayoutState();
    if (!layout) return null;
    const scroll = this.#runtime?.scroll.manager.getState() ?? { x: 0, y: 0 };
    return [
      new RichTextSelectionNode({
        nodeKey: `${this.key.key}:selection`,
        rect: createVisibleWorldRect(layout),
        rects: this.#runtime?.layout.cursor.getSelectionRects() ?? [],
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

  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers({
      onSelectAll: () => void commands.run(SelectAllDocCommand, void 0),
      onEscape: () => {
        if (this.#contextMenuPending) {
          this.#contextMenuPending = false;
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

  public start(): void {
    if (!this.#interaction) return;
    this.#disposers.push(
      this.#interaction.subscribePointerDrag({
        onStart: this.#handlePointerStart.bind(this),
        onMove: this.#handlePointerMove.bind(this),
        onEnd: this.#handlePointerEnd.bind(this),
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

  #handlePointerStart(pointer: DocPointerInput): void {
    const runtime = this.#requireRuntime();
    if (pointer.button !== undefined && pointer.button !== 0) {
      if (pointer.button === 2) {
        this.#contextMenuPending = true;
        pointer.preventDefault();
        runtime.input.text.refocus();
      }
      return;
    }
    this.#contextMenuPending = false;
    pointer.preventDefault();
    this.#cancelScheduledPointerMove();
    const contributed = this.#inputBindings?.resolveSelectionPoint(pointer);
    const point = contributed ?? this.#point(pointer);
    this.#containerGesture = !!contributed;
    const state = runtime.queries.run(ReadDocSelectionQuery, undefined);
    const mode = pointer.shiftKey ? DocSelectionUpdateMode.Extend
      : pointer.metaKey || pointer.ctrlKey ? DocSelectionUpdateMode.Add : DocSelectionUpdateMode.Replace;
    const anchor = pointer.shiftKey ? state.primary?.anchor ?? point : point;
    if ((pointer.clickCount ?? 1) >= 2 && point.type === DocSelectionPointType.Text && mode === DocSelectionUpdateMode.Replace) {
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
    this.#disposePointerCapture = runtime.input.pointer.start({ onRelease: this.#stopPointerSelecting.bind(this) });
    runtime.input.text.refocus();
  }

  #handlePointerMove(pointer: DocPointerInput): void {
    if (!this.#pointerSelecting) return;
    pointer.preventDefault();
    this.#pendingPointerMove = createDeferredPointerInput(pointer);
    if (this.#containerGesture || this.#inputBindings?.resolveSelectionPoint(pointer)) {
      this.#flushScheduledPointerMove();
      return;
    }
    if (this.#pointerMoveFrame !== null) return;
    this.#pointerMoveFrame = this.#requireRuntime().platform.requestAnimationFrame(
      this.#runScheduledPointerMove.bind(this),
    );
  }

  #runScheduledPointerMove(): void {
    this.#pointerMoveFrame = null;
    this.#applyPendingPointerMove();
  }

  #applyPendingPointerMove(): void {
    const pointer = this.#pendingPointerMove;
    this.#pendingPointerMove = null;
    if (!this.#pointerSelecting || !pointer) return;
    const runtime = this.#requireRuntime();
    const head = this.#point(pointer);
    if (this.#anchor) runtime.commands.run(UpdateDocSelectionGestureCommand, {
      anchor: this.#anchor, head, mode: this.#pendingAdd ? DocSelectionUpdateMode.Add : DocSelectionUpdateMode.Extend,
    });
    this.#pendingAdd = false;
    this.#anchor = runtime.queries.run(ReadDocSelectionQuery, undefined).primary?.anchor ?? this.#anchor;

  }

  #handlePointerEnd(): void {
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

  #stopPointerSelecting(): void {
    this.#flushScheduledPointerMove();
    if (this.#pendingAdd && this.#anchor) this.#requireRuntime().commands.run(UpdateDocSelectionGestureCommand, {
      anchor: this.#anchor, head: this.#anchor, mode: DocSelectionUpdateMode.Toggle,
    });
    this.#pendingAdd = false;
    this.#pointerSelecting = false;
    this.#anchor = undefined;
    this.#disposePointerCapture = null;
  }

  #point(pointer: DocPointerInput): DocSelectionPoint {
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
    if (this.#pointerMoveFrame !== null) {
      this.#requireRuntime().platform.cancelAnimationFrame(this.#pointerMoveFrame);
      this.#pointerMoveFrame = null;
    }
    this.#applyPendingPointerMove();
  }

  #cancelScheduledPointerMove(): void {
    if (this.#pointerMoveFrame !== null && this.#runtime) {
      this.#runtime.platform.cancelAnimationFrame(this.#pointerMoveFrame);
    }
    this.#pointerMoveFrame = null;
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

function createDeferredPointerInput(pointer: DocPointerInput): DocPointerInput {
  return {
    ...pointer,
    preventDefault: noopPreventDefault,
  };
}

function noopPreventDefault(): void {}
