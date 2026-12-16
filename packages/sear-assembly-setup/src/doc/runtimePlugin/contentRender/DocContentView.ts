import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocTableNodeType } from '@searsuite/sear-domain-doc';
import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { RenderDocCommand } from '../../DocViewCommands';
import { SearError } from '@searsuite/sear-foundation-error';
import { type DocRenderLayoutState, type SearCoreDoc } from '@searsuite/sear-assembly-core';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { Injectable } from '@searsuite/sear-foundation-di';
import { RichTextBlockNode, RichTextLineRenderer, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { DocContentViewKey } from '../../DocViewKeys';
import { DocTableBlockRenderer } from '../table/DocTableBlockRenderer';

/** Default content renderer for text nodes laid out by the document layout engine. */
@Injectable()
export class DocContentView extends DocView {
  /** DI token for resolving DocContentView. */
  public static readonly symbol = Symbol.for('DocContentView');

  #runtime: DocViewRuntime | null = null;
  #lineRenderer: RichTextLineRenderer | null = null;
  #tableRenderer: DocTableBlockRenderer | undefined;

  /** Creates a DocContentView instance. */
  public constructor() {
    super(DocContentViewKey);
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(RenderDocCommand, () => ({
      id: RenderDocCommand.id,
      execute: () => ({ pipeline: Pipeline.fromInvalidation(RenderDocCommand.id, this.key) }),
    }));
  }
  public render(searCore: SearCoreDoc): Node<NodeProperties>[] | null {
    const layout = searCore.getDocRenderLayoutState();
    if (!layout) return null;
    const nodes: Node<NodeProperties>[] = [];
    const tables = this.#tableRenderer;
    const document = tables ? this.#runtime?.queries.run(ReadDocCommittedStateQuery, undefined).document : undefined;
    for (const block of layout.visibleBlocks) {
      const source = document?.[block.index];
      if (tables && source?.type === DocTableNodeType.Table) {
        nodes.push(
          tables.createBlock(source, block, {
            x: layout.documentRect.x,
            y: layout.documentRect.y + block.rect.y,
            width: block.rect.width,
            height: block.rect.height,
          }),
        );
      } else nodes.push(this.#createRichTextBlockNode(layout, block));
    }
    return nodes;
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#lineRenderer = context.container.resolve(RichTextLineRenderer.symbol);
    if (context.container.hasBinding(DocTableBlockRenderer.symbol))
      this.#tableRenderer = context.container.resolve(DocTableBlockRenderer.symbol);
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
    this.#lineRenderer = null;
    this.#tableRenderer = undefined;
  }

  #createRichTextBlockNode(layout: DocRenderLayoutState, block: DocBlockLayout): RichTextBlockNode {
    const lineRenderer = this.#lineRenderer;
    if (!lineRenderer) throw new SearError('DocContentView is not configured.');
    const lines = layout.layoutCache.snapshot.lines.slice(block.lineStart, block.lineEnd);
    return new RichTextBlockNode({
      block,
      lines,
      font: layout.font,
      rect: {
        x: layout.documentRect.x,
        y: layout.documentRect.y + block.rect.y,
        width: block.rect.width,
        height: Math.max(block.rect.height, block.flowHeight, 1),
      },
      origin: layout.documentRect,
      lineRenderer,
      ...(block.boxes ? { boxes: block.boxes } : {}),
    });
  }
}
