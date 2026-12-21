import { type DocRenderLayoutState } from '@searsuite/sear-assembly-core';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { SearError } from '@searsuite/sear-foundation-error';

import { DocNavigationGranularity } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';

import { SelectAllDocCommand, SelectDocTextUnitCommand, SetDocSelectionCommand } from '@searsuite/sear-assembly-doc';
import { RichTextSelectionNode, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { type DocInteractionRuntime, type DocPointerInput } from '../../DocInteractionRuntime';
import { DocInputBindingRegistry, type DocSelectionDragHandler } from '../../DocInputBindingRegistry';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import {
  DocView,
  type DocKeyboardHandlerRegistrationContext,
  type DocViewRuntime,
  type DocViewSetupContext,
} from '../../DocViewContracts';

import { DocSelectionViewKey } from '../../DocViewKeys';

/** Stable identity for local document selection retained during remounts. */

/** Current document selection exposed as an editor-local typed observation. */

/** Owns document selection commands, select-all shortcut, and pointer drag selection. */
@Injectable()
export class DocSelectionView extends DocView {
  /** DI token for resolving DocSelectionView. */
  public static readonly symbol = Symbol.for('DocSelectionView');

  #runtime: DocViewRuntime | null = null;
  #inputBindings: DocInputBindingRegistry | undefined;
  #interaction: DocInteractionRuntime | null = null;
  #pointerSelecting = false;
  #selectionDrag: DocSelectionDragHandler | undefined;
  #disposePointerCapture: (() => void) | null = null;
  #pendingPointerMove: DocPointerInput | null = null;
  #pointerMoveFrame: number | null = null;
  #disposers: (() => void)[] = [];

  public constructor() {
    super(DocSelectionViewKey);
  }
  public render(): Node<NodeProperties>[] | null {
    if (this.#inputBindings?.hasEmbeddedInputOwner()) return null;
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
    this.#selectionDrag = undefined;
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
        pointer.preventDefault();
        runtime.input.text.refocus();
      }
      return;
    }
    const interaction = this.#requireInteraction();
    pointer.preventDefault();
    this.#cancelScheduledPointerMove();
    const selectionDrag = this.#inputBindings?.beginSelectionDrag(pointer);
    const cursor = interaction.resolveCursorFromPointer(pointer);
    if ((pointer.clickCount ?? 1) >= 2) {
      runtime.commands.run(SelectDocTextUnitCommand, {
        position: cursor,
        granularity: pointer.clickCount! >= 3 ? DocNavigationGranularity.Paragraph : DocNavigationGranularity.Word,
      });
    } else {
      const anchor = pointer.shiftKey ? runtime.queries.run(ReadDocSelectionQuery, undefined).anchor : cursor;
      runtime.commands.run(SetDocSelectionCommand, { selection: { anchor, head: cursor } });
    }
    this.#pointerSelecting = true;
    this.#selectionDrag = selectionDrag;
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = runtime.input.pointer.start({ onRelease: this.#stopPointerSelecting.bind(this) });
    runtime.input.text.refocus();
  }

  #handlePointerMove(pointer: DocPointerInput): void {
    if (!this.#pointerSelecting) return;
    pointer.preventDefault();
    if (this.#selectionDrag?.(pointer)) {
      this.#cancelScheduledPointerMove();
      return;
    }
    this.#pendingPointerMove = createDeferredPointerInput(pointer);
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
    const interaction = this.#requireInteraction();
    const cursor = interaction.resolveCursorFromPointer(pointer);
    runtime.commands.run(SetDocSelectionCommand, {
      selection: {
        anchor: runtime.queries.run(ReadDocSelectionQuery, undefined).anchor,
        head: cursor,
      },
    });
  }

  #handlePointerEnd(): void {
    this.#flushScheduledPointerMove();
    this.#pointerSelecting = false;
    this.#selectionDrag = undefined;
    this.#disposePointerCapture?.();
    this.#disposePointerCapture = null;
  }

  #stopPointerSelecting(): void {
    this.#cancelScheduledPointerMove();
    this.#pointerSelecting = false;
    this.#selectionDrag = undefined;
    this.#disposePointerCapture = null;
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
