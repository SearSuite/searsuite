import { DocBlockInteractionRegistry, DocPlugin, registerStandardDocBlockActions, type DocPluginServiceContext, type DocPluginSetupContext } from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocNodeRegistry, DocNodeRole } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBoardNode } from './DocBoardNode';

/** Registers the Board reference block in both visual and Headless Doc kernels. */
@Injectable()
export class DocBoardPlugin extends DocPlugin<null> {
  public static readonly symbol = Symbol.for('DocBoardPlugin');
  public readonly repaint = true;
  public readonly reflow = true;

  public constructor() {
    super({ key: new PluginKey('DocBoard'), state: null });
  }

  public static registerServices({ container }: DocPluginServiceContext): void {
    container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol).register({
      type: DocBoardNode.nodeType,
      role: DocNodeRole.Block,
      create: (schema) => new DocBoardNode(schema),
    });
  }

  public configure({ container }: DocPluginSetupContext): void {
    if (container.hasBinding(DocBlockInteractionRegistry.symbol))
      registerStandardDocBlockActions(container.resolve(DocBlockInteractionRegistry.symbol), DocBoardNode.nodeType);
  }

  public registerState() {
    return { key: this.key, state: null };
  }
  public apply(): null {
    return null;
  }
}
