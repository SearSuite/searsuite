import {
  DocNodeRegistry,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
  type RichDocNode,
  type RichTextChar,
  type RichTextParagraphLayoutDefaults,
} from '@searsuite/sear-domain-doc';
import { DocLayoutEngine } from '@searsuite/sear-domain-editor';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { TextShaper } from '@searsuite/sear-render-metrics';
import { BlockManager, RichTextRunRenderRegistry } from '@searsuite/sear-render-node';
import { type DocBlockLayoutInput } from './DocBlockLayoutRegistry';

/** One shared text measurement path for top-level and nested paragraphs. */
@Injectable()
export class DocTextLayoutMeasurer {
  public static readonly symbol = Symbol.for('DocTextLayoutMeasurer');

  public constructor(
    @Inject(DocLayoutEngine.symbol) private readonly engine: DocLayoutEngine,
    @Inject(TextShaper.symbol) private readonly shaper: TextShaper,
    @Inject(RichTextInlineStyleRegistry.symbol) private readonly styles: RichTextInlineStyleRegistry,
    @Inject(RichTextRunRenderRegistry.symbol) private readonly runs: RichTextRunRenderRegistry,
    @Inject(RichTextLineBoxRegistry.symbol) private readonly lineBoxes: RichTextLineBoxRegistry,
    @Inject(DocNodeRegistry.symbol) private readonly nodes: DocNodeRegistry,
  ) {}

  /** Reuses one shaping workspace while recursively laying out a single materialized block. */
  public createSession(
    font: string | undefined,
    defaults: RichTextParagraphLayoutDefaults,
  ): Pick<DocBlockLayoutInput, 'measureInline' | 'measureParagraph'> {
    const manager = new BlockManager(this.shaper, this.styles, this.runs, this.lineBoxes, font, defaults, this.nodes);
    return {
      measureInline: (node: RichDocNode, childIndex: number): readonly RichTextChar[] =>
        manager.measureInline(node, childIndex),
      measureParagraph: (node, width, chars, path) => {
        manager.clear();
        manager.add(node, [...chars]);
        const measured = this.engine.buildSnapshotForBlocks([node], manager, [0], [0], width, 0);
        return {
          lines: measured.snapshot.lines.map((line) => ({
            ...line,
            textNodePath: [...path, ...line.textNodePath.slice(1)],
          })),
          height: Math.max(1, measured.blocks[0]?.rect.height ?? 1),
          flowHeight: measured.blocks[0]?.flowHeight,
        };
      },
    };
  }
}
