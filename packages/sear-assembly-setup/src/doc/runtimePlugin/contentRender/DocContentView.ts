import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { RenderDocCommand } from '../../DocViewCommands';
import { SearError } from '@searsuite/sear-foundation-error';
import { type DocRenderLayoutState, type SearCoreDoc } from '@searsuite/sear-assembly-core';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { Injectable } from '@searsuite/sear-foundation-di';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { FixBoxNode, RichTextBlockNode, RichTextLineRenderer, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { DocContentViewKey } from '../../DocViewKeys';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { type DocBlockMovePreview, docBlockMoveOffset, readDocBlockMoveProjection } from '../blockInteraction/DocBlockMovePreview';
import { DocBlockDragBackgroundNode } from './DocBlockDragBackgroundNode';

/** Default content renderer for text nodes laid out by the document layout engine. */
@Injectable()
export class DocContentView extends DocView {
  /** DI token for resolving DocContentView. */
  public static readonly symbol = Symbol.for('DocContentView');

  #runtime: DocViewRuntime | null = null;
  #lineRenderer: RichTextLineRenderer | null = null;
  public readonly requiresDocumentLayout = true;
  public readonly retainsDocumentBlocks = true;
  #blockLayouts: DocBlockLayoutRegistry | undefined;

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
    const layouts = this.#blockLayouts;
    const preview = this.#runtime ? readDocBlockMoveProjection(this.#runtime.queries) : undefined;
    const document = layouts?.hasBlockRenderers()
      ? this.#runtime?.queries.run(ReadDocCommittedStateQuery, undefined).document
      : undefined;
    const previewId = preview && layout.layoutCache.getBlockByIndex(preview.sourceIndex)?.id;
    const viewScale = this.#runtime?.render.context.getViewScale() ?? 1;
    if (preview?.slot) nodes.push(new FixBoxNode<NodeProperties>(preview.slot, {
      nodeKey: `${previewId}:move-slot`, depth: 0, fill: '#edf2fc', strokeWidth: 0, strokeInside: true, skipHit: true,
    }));
    if (preview?.backdrop) nodes.push(new DocBlockDragBackgroundNode(`${previewId}:move-background`, preview.backdrop, viewScale));
    const visibleSources: RichDocNode[] = [];
    for (const block of layout.visibleBlocks) {
      const offset = docBlockMoveOffset(preview, block.index);
      const source = document?.[block.index];
      if (source) visibleSources.push(source);
      const custom = source && layouts?.createBlock(source, block, {
        x: layout.documentRect.x + offset.x,
        y: layout.documentRect.y + block.rect.y + offset.y,
        width: block.rect.width,
        height: block.rect.height,
      });
      const node = custom ?? this.#createRichTextBlockNode(layout, block, offset, nodes, preview);
      if (preview?.lifted[block.index]) {
        if (!preview.backdrop) nodes.push(new DocBlockDragBackgroundNode(`${block.id}:move-background`, {
          x: node.x, y: node.y, width: node.width, height: block.rect.height,
        }, viewScale));
        node.depth = 3;
      }
      nodes.push(node);
    }
    if (document) layouts?.retainVisibleBlocks(visibleSources);
    return nodes;
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#lineRenderer = context.container.resolve(RichTextLineRenderer.symbol);
    this.#blockLayouts = context.container.resolve(DocBlockLayoutRegistry.symbol);
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
    this.#lineRenderer = null;
    this.#blockLayouts = undefined;
  }

  #createRichTextBlockNode(layout: DocRenderLayoutState, block: DocBlockLayout, offset: Readonly<CoordinatePoint>,
    nodes: Node<NodeProperties>[], preview?: DocBlockMovePreview,
  ): RichTextBlockNode {
    const lineRenderer = this.#lineRenderer;
    if (!lineRenderer) throw new SearError('DocContentView is not configured.');
    let lines = layout.layoutCache.snapshot.lines.slice(block.lineStart, block.lineEnd);
    const subtree = preview?.subtree;
    if (subtree && preview.backdrop && block.handles?.length) {
      const lifted: typeof lines = [];
      const body = preview.backdrop;
      const source = preview.sourceIndex === block.index;
      const remaining: typeof lines = [];
      for (const line of lines) {
        if (source && subtree.path.every((rank, depth) => line.textNodePath[depth] === rank)) {
          const copy = { ...line, x: line.x - subtree.left + subtree.inset };
          if (subtree.inset && line.textNodePath.length === subtree.path.length + 2) delete copy.marker;
          lifted.push(copy);
          continue;
        }
        const delta = subtree.shifts.get(line.y) ?? 0;
        remaining.push(delta ? { ...line, y: line.y + delta } : line);
      }
      if (lifted.length) nodes.push(new RichTextBlockNode({
        block: { id: block.id + ':lifted', index: block.index }, floating: true,
        lines: lifted, font: layout.font, rect: body,
        origin: { x: body.x, y: body.y - subtree.top }, lineRenderer,
      }));
      lines = remaining;
    }
    const origin = { x: layout.documentRect.x + offset.x, y: layout.documentRect.y + offset.y };
    return new RichTextBlockNode({
      block,
      lines,
      font: layout.font,
      rect: {
        x: origin.x,
        y: origin.y + block.rect.y,
        width: block.rect.width,
        height: Math.max(block.rect.height, block.flowHeight, 1),
      },
      origin,
      lineRenderer,
      ...(block.boxes ? { boxes: block.boxes } : {}),
      ...(block.horizontalViewport ? { horizontalViewport: block.horizontalViewport } : {}),
    });
  }
}
