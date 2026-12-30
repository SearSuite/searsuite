import { getPrimaryDocTextRange } from '@searsuite/sear-domain-doc';
import {
  BeginDocTextDragCommand,
  UpdateDocTextDragCommand,
  EndDocTextDragCommand,
  CancelDocTextDragCommand,
  ReadDocTextDragQuery,
  ReadDocNavigationSnapshotQuery,
} from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { docCursorToPoint, isCollapsed, compareCursor, normalizeSelection } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { RichTextCaretNode, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { DocViewRuntimeCapability, type DocInteractionRuntime, type DocPointerInput } from '../../DocViewCapabilities';
import {
  DocView,
  type DocViewRuntime,
  type DocViewSetupContext,
  type DocKeyboardHandlerRegistrationContext,
} from '../../DocViewContracts';

/** Optional native text transfer gesture; all semantic drag transitions are commands. */
@Injectable()
export class DocTextDragView extends DocView {
  public static readonly symbol = Symbol.for('DocTextDragView');
  #runtime: DocViewRuntime | null = null;
  #interaction: DocInteractionRuntime | null = null;
  #disposePointer: (() => void) | null = null;
  #unsubscribe: (() => void) | null = null;
  public constructor() {
    super(new PluginKey('DocTextDragView'));
  }
  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#interaction = context.runtime.extensions.get(DocViewRuntimeCapability.Interaction) ?? null;
  }
  public start(): void {
    if (!this.#runtime?.commands.has(BeginDocTextDragCommand)) return;
    this.#unsubscribe =
      this.#interaction?.subscribePointerDrag({
        onStart: (pointer) => {
          const runtime = this.#runtime!,
            interaction = this.#interaction!;
          if ((pointer.button ?? 0) !== 0 || pointer.shiftKey || (pointer.clickCount ?? 1) > 1) return;
          const state = runtime.queries.run(ReadDocSelectionQuery, undefined);
          const selection = state.selections.length === 1 ? getPrimaryDocTextRange(state) : undefined;
          if (!selection) return;
          if (isCollapsed(selection)) return;
          const position = interaction.resolveCursorFromPointer(pointer),
            { start, end } = normalizeSelection(selection);
          if (compareCursor(position, start) < 0 || compareCursor(position, end) >= 0) return;
          runtime.commands.run(BeginDocTextDragCommand, {
            position, pointer: { x: pointer.viewX, y: pointer.viewY }, operation: pointer.altKey ? 'copy' : 'move',
          });
          if (!runtime.queries.run(ReadDocTextDragQuery, undefined).active) return;
          this.#claim(pointer);
          this.#disposePointer?.();
          this.#disposePointer = runtime.input.drag.start({
            owner: this.key.key,
            onRelease: () => this.#cancel(),
            onCancel: () => this.#cancel(),
          });
          runtime.input.text.refocus();
        },
        onMove: (pointer) => {
          const runtime = this.#runtime;
          if (!runtime || !runtime.queries.run(ReadDocTextDragQuery, undefined).active) return;
          this.#claim(pointer);
          runtime.commands.run(UpdateDocTextDragCommand, {
            target: this.#interaction!.resolveCursorFromPointer(pointer),
            pointer: { x: pointer.viewX, y: pointer.viewY },
            operation: pointer.altKey ? 'copy' : 'move',
          });
        },
        onEnd: () => {
          if (!this.#runtime?.queries.run(ReadDocTextDragQuery, undefined).active) return;
          this.#runtime.commands.run(EndDocTextDragCommand, undefined);
          this.#release();
        },
      }) ?? null;
  }
  public registerKeyboardHandlers({ bindings }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers({
      onEscape: () => {
        if (
          !this.#runtime?.queries.has(ReadDocTextDragQuery) ||
          !this.#runtime.queries.run(ReadDocTextDragQuery, undefined).active
        )
          return false;
        this.#cancel();
        return true;
      },
    });
  }
  public render(): Node<NodeProperties>[] | null {
    const runtime = this.#runtime;
    if (!runtime?.queries.has(ReadDocTextDragQuery)) return null;
    const drag = runtime.queries.run(ReadDocTextDragQuery, undefined);
    const snapshot = runtime.queries.run(ReadDocNavigationSnapshotQuery, undefined);
    const layout = runtime.layout.core.getDocRenderLayoutState();
    if (!drag.dragging || !drag.target || !snapshot || !layout) return null;
    const point = docCursorToPoint(drag.target, snapshot);
    const scroll = runtime.scroll.manager.getState();
    return [
      new RichTextCaretNode({
        nodeKey: `${this.key.key}:target`,
        rect: { x: scroll.x, y: scroll.y, width: layout.viewport.width, height: layout.viewport.height },
        caret: { ...point, x: layout.documentRect.x + point.x, y: layout.documentRect.y + point.y, visible: true },
        scroll,
        viewportOverlay: true,
        depth: 10_025,
      }),
    ];
  }
  #claim(pointer: DocPointerInput): void {
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
  }
  #release(): void {
    const dispose = this.#disposePointer;
    this.#disposePointer = null;
    dispose?.();
  }
  #cancel(): void {
    if (this.#runtime?.commands.has(CancelDocTextDragCommand))
      this.#runtime.commands.run(CancelDocTextDragCommand, undefined);
    this.#release();
  }
  public destroyView(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#release();
    this.#runtime = null;
    this.#interaction = null;
  }
}
