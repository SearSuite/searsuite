import { type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { DocEditingStatePlugin } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery, type DocKernel } from '@searsuite/sear-assembly-doc-kernel';
import {
  type LayoutLine,
  type DocBlockHorizontalViewport,
  type RichDocNode,
  type RichTextBlockBox,
  type RichTextChar,
  type RichTextParagraphLayoutDefaults,
} from '@searsuite/sear-domain-doc';
import { type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { type DocBlockLayout, type DocChildBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { layoutDocParagraph, layoutDocText } from './runtimePlugin/paragraph/layoutDocParagraph';

/** Geometry local to the node being laid out. Inline leaves return chars for their parent paragraph. */
export interface DocBlockContentLayout {
  /** Local child geometry exposed to generic block manipulation views. */
  readonly handles?: readonly DocChildBlockLayout[];
  readonly horizontalViewport?: DocBlockHorizontalViewport;
  /** Immutable geometry owned by the contributing block view. */
  readonly viewGeometry?: Readonly<Record<string, unknown>>;
  readonly lines: readonly LayoutLine[];
  readonly height: number;
  /** Intrinsic width supplied by a block that owns its own view. */
  readonly width?: number;
  readonly boxes?: readonly RichTextBlockBox[];
  readonly chars?: readonly RichTextChar[];
  readonly flowHeight?: number;
  readonly canRefreshPaint?: boolean;
  /** The measured lines can move with their paragraph when only the root rank changes. */
  readonly relativePaths?: boolean;
}

/** A request for one node; child requests retain the full document path. */
export interface DocBlockLayoutInput {
  /** Immediate semantic container used to inherit defaults for inline runs. */
  readonly parent?: RichDocNode | undefined;
  readonly node: RichDocNode;
  readonly path: readonly number[];
  readonly width: number;
  /** Preferred height supplied by the enclosing layout, when it owns that dimension. */
  readonly preferredHeight?: number | undefined;
  readonly paragraphDefaults: RichTextParagraphLayoutDefaults;
  readonly columns?: number;
  /** Measures a child or descendant at indices relative to this node. */
  layoutChild(
    node: RichDocNode,
    childPath: number | readonly number[],
    width: number,
    columns?: number,
    preferredHeight?: number,
  ): DocBlockContentLayout;
  /** Inherited block typography and flow metrics when measuring nested content. */
  blockPresentation?(node: RichDocNode): import('@searsuite/sear-domain-doc').DocTextBlockPresentation | undefined;
  measureInline(node: RichDocNode, childIndex: number, parent?: RichDocNode): readonly RichTextChar[];
  measureParagraph(
    node: RichDocNode,
    width: number,
    chars: readonly RichTextChar[],
    path: readonly number[],
  ): DocBlockContentLayout;
}

/** Presentation-owned layout policy for a document node type. */
export interface DocBlockLayoutContribution {
  readonly nodeType: string;
  layout(input: DocBlockLayoutInput): DocBlockContentLayout;
  /** Optionally renders a complete root block using its measured geometry. */
  createBlock?(node: RichDocNode, block: DocBlockLayout, rect: PositionRectProps, committedSource: RichDocNode): Node<NodeProperties>;
  /** Applies committed document operations before measuring or painting the new snapshot. */
  updateDocument?(previous: readonly RichDocNode[], document: readonly RichDocNode[], operations: readonly RichDocOTOperation[]): void;
  /** Releases view sessions for blocks that have left the rendered viewport. */
  retainVisibleBlocks?(blocks: readonly RichDocNode[]): void;
}

/** Editor-local recursive layout dispatch; visual assembly owns its registrations. */
@Injectable()
export class DocBlockLayoutRegistry {
  public static readonly symbol = Symbol.for('DocBlockLayoutRegistry');
  readonly #contributions = new Map<string, DocBlockLayoutContribution>([
    ['paragraph', { nodeType: 'paragraph', layout: layoutDocParagraph }],
    ['text', { nodeType: 'text', layout: layoutDocText }],
  ]);
  #assertWrite: (() => void) | undefined;
  #previousDocument: readonly RichDocNode[] | undefined;
  readonly #previews = new Map<number, { source: RichDocNode; projected: RichDocNode }>();
  readonly #changedPreviews = new Set<number>();

  public enforceWriteBoundary(assertWrite: () => void): void {
    if (this.#assertWrite) throw new SearError('Block layout write boundary is already installed.');
    this.#assertWrite = assertWrite;
    Object.freeze(this);
  }

  public register(contribution: DocBlockLayoutContribution): () => void {
    this.#assertWrite?.();
    if (this.#contributions.has(contribution.nodeType))
      throw new SearError(`Duplicate block layout: ${contribution.nodeType}`);
    const registration = Object.freeze({
      nodeType: contribution.nodeType,
      layout: contribution.layout.bind(contribution),
      ...(contribution.createBlock ? { createBlock: contribution.createBlock.bind(contribution) } : {}),
      ...(contribution.updateDocument ? { updateDocument: contribution.updateDocument.bind(contribution) } : {}),
      ...(contribution.retainVisibleBlocks ? { retainVisibleBlocks: contribution.retainVisibleBlocks.bind(contribution) } : {}),
    });
    this.#contributions.set(registration.nodeType, registration);
    return () => {
      this.#assertWrite?.();
      if (this.#contributions.get(registration.nodeType) === registration)
        this.#contributions.delete(registration.nodeType);
    };
  }

  /** Sets or clears a local, revision-bound root-block projection under presentation command authority. */
  public setBlockPreview(index: number, source: RichDocNode, projected: RichDocNode | null): void {
    this.#assertWrite?.();
    const previous = this.#previews.get(index);
    if (projected) {
      if (projected.type !== source.type || projected.id !== source.id) throw new SearError('A block preview must retain its source identity and type.');
      if (previous?.source === source && previous.projected === projected) return;
      this.#previews.set(index, { source, projected });
    } else {
      if (previous?.source !== source) return;
      this.#previews.delete(index);
    }
    this.#changedPreviews.add(index);
  }

  /** Resolves a preview only at the original committed source and rank. */
  public projectBlock(source: RichDocNode, index: number): RichDocNode {
    const preview = this.#previews.get(index);
    return preview?.source === source ? preview.projected : source;
  }

  public hasBlockPreviews(): boolean { return this.#previews.size > 0; }

  /** Consumes local reflows and invalidates previews whose committed source has changed. */
  public takePreviewChanges(document: readonly RichDocNode[]): readonly number[] {
    this.#assertWrite?.();
    for (const [index, preview] of this.#previews) {
      if (document[index] === preview.source) continue;
      this.#previews.delete(index);
      this.#changedPreviews.add(index);
    }
    if (!this.#changedPreviews.size) return [];
    const indexes = [...this.#changedPreviews];
    this.#changedPreviews.clear();
    return indexes;
  }

  /** Reports whether a node type has an explicit layout policy. */
  public has(nodeType: string): boolean {
    return this.#contributions.has(nodeType);
  }

  /** Reports whether any registered layout owns a complete block renderer. */
  public hasBlockRenderers(): boolean {
    for (const contribution of this.#contributions.values()) if (contribution.createBlock) return true;
    return false;
  }

  /** Reports whether any custom block view consumes committed document operations. */
  public hasDocumentUpdates(): boolean {
    for (const contribution of this.#contributions.values()) if (contribution.updateDocument) return true;
    return false;
  }

  /** Subscribes the block projections before Core renders committed document publications. */
  public subscribeDocumentChanges(register: (listener: Parameters<DocKernel['registerPublicationConsumer']>[0]) => () => void, queries: DocQueryRegistry): () => void {
    return register((publication) => {
      if (!this.hasDocumentUpdates()) return;
      const document = queries.run(ReadDocCommittedStateQuery, undefined).document;
      if (document === this.#previousDocument) return;
      const operations = (publication.effect?.transactions ?? [])
        .filter((transaction) => transaction.pluginKey?.key === DocEditingStatePlugin.pluginKey.key)
        .flatMap((transaction) => transaction.operations as RichDocOTOperation[]);
      this.#updateDocument(document, operations);
    });
  }

  /** Delivers each committed source transition once, before the new layout is prepared. */
  #updateDocument(document: readonly RichDocNode[], operations: readonly RichDocOTOperation[]): void {
    const previous = this.#previousDocument;
    if (previous === document) return;
    for (const contribution of this.#contributions.values()) {
      if (!contribution.updateDocument) continue;
      this.#previousDocument = document;
      if (previous) contribution.updateDocument(previous, document, operations);
    }
  }

  /** Keeps mounted custom views only for currently visible root blocks. */
  public retainVisibleBlocks(blocks: readonly RichDocNode[]): void {
    // Keep the committed session alive while its local preview is visible.
    const retained = this.#previews.size ? [...blocks, ...[...this.#previews.values()].filter(({ source }) => blocks.includes(source)).map(({ projected }) => projected)] : blocks;
    for (const contribution of this.#contributions.values()) {
      if (contribution.retainVisibleBlocks) {
        contribution.retainVisibleBlocks(retained.filter((block) => block.type === contribution.nodeType));
      }
    }
  }

  /** Dispatches custom root block rendering through its node type registration. */
  public createBlock(node: RichDocNode, block: DocBlockLayout, rect: PositionRectProps): Node<NodeProperties> | undefined {
    return this.#contributions.get(node.type)?.createBlock?.(this.projectBlock(node, block.index), block, rect, node);
  }

  /** Selects a registered strategy or the paragraph-compatible default, then recurses via layoutChild. */
  public layout(
    input: Omit<DocBlockLayoutInput, 'layoutChild'> & { readonly flowSpacing?: number },
  ): DocBlockContentLayout {
    const visit = (
      node: RichDocNode,
      path: readonly number[],
      width: number,
      columns?: number,
      preferredHeight?: number,
      parent?: RichDocNode,
    ): DocBlockContentLayout => {
      const strategy =
        this.#contributions.get(node.type)?.layout ?? ('text' in node ? layoutDocText : layoutDocParagraph);
      return strategy({
        ...input,
        node,
        parent,
        path,
        width,
        preferredHeight,
        ...(columns === undefined ? {} : { columns }),
        layoutChild: (child, childPath, childWidth, childColumns, childPreferredHeight) =>
          visit(
            child,
            typeof childPath === 'number' ? [...path, childPath] : [...path, ...childPath],
            childWidth,
            childColumns,
            childPreferredHeight,
            node,
          ),
      });
    };
    const result = visit(input.node, input.path, input.width, input.columns, input.preferredHeight);
    return { ...result, flowHeight: (result.flowHeight ?? result.height) + (input.flowSpacing ?? 0) };
  }
}
