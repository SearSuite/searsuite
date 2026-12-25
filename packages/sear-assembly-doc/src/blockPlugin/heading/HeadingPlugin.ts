import { DocHeadingLevel, DocNodeRole, DocNodeRegistry, HeadingNode, readDocHeadingLevel,
  type DocNodeRegistrar, type RichDocNode } from '@searsuite/sear-domain-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocPlugin, type DocPluginServiceContext, type DocPluginSetupContext } from '../../plugin/DocPluginContracts';
import { registerStandardDocBlockActions } from '../../blockInteraction/DocBlockEditingPlugin';
import { DocBlockInteractionRegistry } from '../../blockInteraction/DocBlockInteractionRegistry';
import { BoldTextStyleKey } from '../../inlinePlugin/bold/BoldTextStylePlugin';
import { FontSizeTextStyleKey } from '../../inlinePlugin/fontSize/FontSizeTextStylePlugin';

const typography = [
  [DocHeadingLevel.H1, 32, 700, 24, 12],
  [DocHeadingLevel.H2, 26, 700, 20, 10],
  [DocHeadingLevel.H3, 22, 600, 16, 8],
  [DocHeadingLevel.H4, 19, 600, 14, 6],
  [DocHeadingLevel.H5, 17, 600, 12, 4],
  [DocHeadingLevel.H6, 16, 600, 10, 4],
] as const;

const presets = typography.map(([level, fontSize, weight, before, after]) => ({
  variant: { id: HeadingNode.nodeType + level, label: 'Heading ' + level, attrs: { level }, shortcut: level, outlineLevel: level },
  presentation: { before, after, inline: { [FontSizeTextStyleKey.FontSize]: fontSize, [BoldTextStyleKey.Bold]: weight } },
}));

/** Install the same semantic heading behavior in document and cell editing sessions. */
export function registerHeadingDocNode(registry: DocNodeRegistrar): void {
  registry.register({
    type: HeadingNode.nodeType,
    role: DocNodeRole.Block,
    create: (schema) => new HeadingNode(schema),
    textBlock: {
      variants: presets.map(({ variant }) => variant),
      attributes: ['level'],
      exitOnBackspace: true,
      exitOnSplit: true,
      presentation: (node: RichDocNode) => presets[readDocHeadingLevel(node.attrs) - 1].presentation,
    },
  });
}

/** Semantic headings reuse text-block editing, layout, history and standard block actions. */
@Injectable()
export class HeadingPlugin extends DocPlugin<null> {
  /** Editor-local plugin token. */
  public static readonly symbol = Symbol.for('HeadingPlugin');
  public readonly repaint = true;
  public readonly reflow = true;

  /** Creates a semantic heading contribution. */
  public constructor() {
    super({ key: new PluginKey('DocHeading'), state: null });
  }
  public static registerServices({ container }: DocPluginServiceContext): void {
    registerHeadingDocNode(container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol));
  }
  public registerState() { return { key: this.key, state: null }; }
  public apply(): null { return null; }
  public configure({ container }: DocPluginSetupContext): void {
    if (container.hasBinding(DocBlockInteractionRegistry.symbol))
      registerStandardDocBlockActions(container.resolve(DocBlockInteractionRegistry.symbol), HeadingNode.nodeType);
  }
}
