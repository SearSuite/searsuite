import { type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { isDocBlockSelection, isDocTextSelection, resolveDocNodeId, resolveNode, docPathsEqual } from '@searsuite/sear-domain-doc';
import { Inject, Injectable, Scope } from '@searsuite/sear-foundation-di';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';
import { DocPlugin, type DocPluginServiceContext } from '../plugin/DocPluginContracts';
import { DocBlockInteractionRegistry, ReadDocBlockInteractionQuery } from './DocBlockInteractionRegistry';

/** Publishes node-owned block interactions without implementing their commands or storing another selection. */
@Injectable()
export class DocBlockInteractionPlugin extends DocPlugin<null> {
  public static readonly symbol = Symbol.for('DocBlockInteractionPlugin');
  public readonly repaint = false;
  public readonly reflow = false;
  readonly #registry: DocBlockInteractionRegistry;
  readonly #input: DocEditingStatePlugin;

  public constructor(
    @Inject(DocBlockInteractionRegistry.symbol) registry: DocBlockInteractionRegistry,
    @Inject(DocEditingStatePlugin.symbol) input: DocEditingStatePlugin,
  ) {
    super({ key: new PluginKey('DocBlockInteraction'), state: null });
    this.#registry = registry;
    this.#input = input;
  }
  public static registerServices({ container }: DocPluginServiceContext): void {
    container.register(DocBlockInteractionRegistry.symbol, DocBlockInteractionRegistry, Scope.Singleton);
  }
  public registerState() { return { key: this.key, state: null }; }
  public apply(): null { return null; }
  public start(): void { this.#registry.seal(); }
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocBlockInteractionQuery, (address) => {
      const path = typeof address === 'number' ? [address] : [...address];
      const index = path[0];
      const rank = path.at(-1)!;
      const parentPath = path.slice(0, -1);
      const { pendingDoc, docSelection } = this.#input.session;
      if (!Number.isSafeInteger(index) || docSelection.selections.some((item) => isDocTextSelection(item) && item.draft)) return null;
      const parent = parentPath.length ? resolveNode(pendingDoc, parentPath) : undefined;
      if (parentPath.length && !parent) return null;
      const siblings = parent?.content ?? pendingDoc;
      const node = siblings[rank];
      if (!node) return null;
      const contribution = this.#registry.read({ index: rank, node, count: siblings.length, ...(parent ? { parent } : {}) });
      if (!contribution) return null;
      const selected = docSelection.selections[0];
      return {
        index,
        id: resolveDocNodeId(node, path),
        ...(parent ? { path } : {}),
        selected: docSelection.selections.length === 1 && isDocBlockSelection(selected) &&
          docPathsEqual(selected.parentPath, parentPath) && selected.from === rank && selected.to === rank + 1,
        ...contribution,
      };
    });
  }
}
