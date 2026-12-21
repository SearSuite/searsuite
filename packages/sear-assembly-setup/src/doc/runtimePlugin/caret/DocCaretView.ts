import { getPrimaryDocTextRange } from '@searsuite/sear-domain-doc';
import { type DocRenderLayoutState } from '@searsuite/sear-assembly-core';
import { SearError } from '@searsuite/sear-foundation-error';

import { MoveDocCursorCommand } from '@searsuite/sear-assembly-doc';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocCursorDirection } from '@searsuite/sear-domain-commands';
import { Inject, Injectable, Scope } from '@searsuite/sear-foundation-di';
import {
  RichTextCaretNode,
  RichTextCompositionNode,
  type Node,
  type NodeProperties,
} from '@searsuite/sear-render-node';
import { DocCaretState } from '../../DocCaretState';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import {
  DocView,
  type DocKeyboardHandlerRegistrationContext,
  type DocViewRuntime,
  type DocViewServiceContext,
  type DocViewSetupContext,
} from '../../DocViewContracts';

import { DocCaretViewKey } from '../../DocViewKeys';

/** Owns caret movement, focus, blink state, and caret overlay rendering. */
@Injectable()
export class DocCaretView extends DocView {
  readonly #caretState: DocCaretState;

  /** DI token for resolving DocCaretView. */
  public static readonly symbol = Symbol.for('DocCaretView');

  #runtime: DocViewRuntime | null = null;
  #inputBindings: DocInputBindingRegistry | undefined;

  /** Creates a DocCaretView instance. */
  public constructor(
    @Inject(DocCaretState.symbol)
    caretState: DocCaretState,
  ) {
    super(DocCaretViewKey);
    this.#caretState = caretState;
  }

  /** Registers caret-owned state before the plugin is resolved. */
  public static registerServices(context: DocViewServiceContext): void {
    context.container.register(DocCaretState.symbol, DocCaretState, Scope.Singleton);
  }

  public render(): Node<NodeProperties>[] | null {
    if (this.#inputBindings?.hasEmbeddedInputOwner()) return null;
    const layout = this.#runtime?.layout.core.getDocRenderLayoutState();
    if (!layout) return null;
    const runtime = this.#requireRuntime();
    const cursor = runtime.layout.cursor.getCursor();
    if (!cursor) return null;
    const range = getPrimaryDocTextRange(runtime.queries.run(ReadDocSelectionQuery, undefined));
    if (!range) return null;
    const head = range.head;
    const localViewport = layout.layoutCache.getBlockByIndex(head.path[0])?.horizontalViewport;
    if (localViewport && (cursor.x < layout.documentRect.x || cursor.x > layout.documentRect.x + localViewport.width)) return null;
    const scroll = runtime.scroll.manager.getState();
    const composition = runtime.extensions.get(DocViewRuntimeCapability.Composition) ?? null;
    const rect = createVisibleWorldRect(layout);
    return [
      new RichTextCompositionNode({
        nodeKey: `${this.key.key}:composition`,
        rect,
        text: composition?.getText() ?? '',
        font: composition?.getFont() ?? '16px sans-serif',
        anchor: { x: cursor.x, y: cursor.y, height: cursor.height || 10 },
        scroll,
        viewportOverlay: true,
        depth: 10_019,
      }),
      new RichTextCaretNode({
        nodeKey: `${this.key.key}:caret`,
        rect,
        caret: {
          x: cursor.x,
          y: cursor.y,
          height: cursor.height || 10,
          ascent: cursor.ascent,
          descent: cursor.descent,
          visible: cursor.visible,
          pixelOffset: composition?.getCaretPixelOffset() ?? 0,
        },
        scroll,
        viewportOverlay: true,
        depth: 10_020,
      }),
    ];
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#inputBindings = context.container.resolve(DocInputBindingRegistry.symbol);
    context.runtime.extensions.register(DocViewRuntimeCapability.CaretState, this.#caretState);
  }

  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers({
      onTextNavigation: (intent) => {
        const height = this.#runtime?.layout.core.getDocRenderLayoutState()?.viewport.height;
        void commands.run(MoveDocCursorCommand, { ...intent, ...(height ? { pageHeight: height } : {}) });
      },
      onArrowLeft: (shiftKey) =>
        void commands.run(MoveDocCursorCommand, { direction: DocCursorDirection.Left, shiftKey }),
      onArrowRight: (shiftKey) =>
        void commands.run(MoveDocCursorCommand, { direction: DocCursorDirection.Right, shiftKey }),
      onArrowUp: (shiftKey) => void commands.run(MoveDocCursorCommand, { direction: DocCursorDirection.Up, shiftKey }),
      onArrowDown: (shiftKey) =>
        void commands.run(MoveDocCursorCommand, { direction: DocCursorDirection.Down, shiftKey }),
    });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
    this.#inputBindings = undefined;
  }

  #requireRuntime(): DocViewRuntime {
    if (!this.#runtime) throw new SearError('DocCaretView is not configured.');
    return this.#runtime;
  }
}

function createVisibleWorldRect(layout: DocRenderLayoutState) {
  const scroll = layout.scroll;
  return {
    x: scroll.x,
    y: scroll.y,
    width: layout.viewport.width,
    height: layout.viewport.height,
  };
}
