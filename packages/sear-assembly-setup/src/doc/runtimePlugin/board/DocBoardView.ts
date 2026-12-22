import { DocBoardNode, readDocBoardAttrs } from '@searsuite/sear-assembly-board';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import {
  EmbeddedEditorAncestrySymbol,
  EmbeddedEditorViewRegistry,
  EmbeddedEditorViewSlot,
  type EmbeddedEditorReference,
} from '@searsuite/sear-render-context';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { DocView, type DocViewSetupContext } from '../../DocViewContracts';
import { DocBoardBlockNode } from './DocBoardBlockNode';

/** Contributes Board layout and retains mounted visible blocks independently of scene-node replacement. */
@Injectable()
export class DocBoardView extends DocView {
  public static readonly symbol = Symbol.for('DocBoardView');
  #disposeLayout: (() => void) | undefined;
  readonly #slots = new Map<RichDocNode, EmbeddedEditorViewSlot>();

  public constructor() {
    super(new PluginKey('DocBoardView'));
  }

  public configure({ container }: DocViewSetupContext): void {
    const registry = container.resolve<EmbeddedEditorViewRegistry>(EmbeddedEditorViewRegistry.symbol);
    const ancestry = container.hasBinding(EmbeddedEditorAncestrySymbol)
      ? container.resolve<readonly EmbeddedEditorReference[]>(EmbeddedEditorAncestrySymbol)
      : [];
    this.#disposeLayout = container.resolve<DocBlockLayoutRegistry>(DocBlockLayoutRegistry.symbol).register({
      nodeType: DocBoardNode.nodeType,
      layout(input) {
        const attrs = readDocBoardAttrs(input.node);
        return { lines: [], width: Math.min(attrs.width, input.width), height: attrs.height };
      },
      createBlock: (source, block, rect) => {
        let slot = this.#slots.get(source);
        if (!slot) {
          slot = new EmbeddedEditorViewSlot(
            registry,
            { type: DocBoardNode.nodeType, resourceId: readDocBoardAttrs(source).resourceId },
            ancestry,
          );
          this.#slots.set(source, slot);
        }
        return new DocBoardBlockNode(
          block,
          { ...rect, width: Math.min(rect.width, readDocBoardAttrs(source).width) },
          slot,
        );
      },
      retainVisibleBlocks: (blocks) => {
        const visible = new Set(blocks);
        for (const [source, slot] of this.#slots) {
          if (visible.has(source)) continue;
          slot.destroy();
          this.#slots.delete(source);
        }
      },
    });
  }

  public destroyView(): void {
    this.#disposeLayout?.();
    this.#disposeLayout = undefined;
    for (const slot of this.#slots.values()) slot.destroy();
    this.#slots.clear();
  }
}
