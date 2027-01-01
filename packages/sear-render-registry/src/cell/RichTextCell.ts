import { FixBoxNode, Node } from '@searsuite/sear-render-node';
import { Cell, CellProperties, type CellContentMetrics, type CellMeasurementContext } from '../Cell';
import { CellType, formatCellText } from '@searsuite/sear-domain-cell-types';
import { extractRichText } from '@searsuite/sear-domain-cell-types';
import { EmbeddedEditorRenderNode } from './EmbeddedEditorRenderNode';
import type { SheetDocumentNode } from '@searsuite/sear-sheet-editor-contract';

/** Renderer for persisted rich-text cell values. */
export class RichTextCell extends Cell<CellProperties<SheetDocumentNode[]>> {
  /** Built-in rich-text cell type symbol. */
  public static readonly symbol: symbol = Symbol.for(CellType.RichText);

  /** Rich text may require more room than its plain display text. */
  public static measureContent(data: CellProperties, plain: CellContentMetrics, context: CellMeasurementContext): CellContentMetrics {
    const rich = Array.isArray(data.value) ? context.measureRichText(data.value as SheetDocumentNode[]) : undefined;
    return rich ? { width: Math.max(plain.width, rich.width), height: Math.max(plain.height, rich.height) } : plain;
  }

  /** Renders a rich-text document inside the cell bounds. */
  render(): Node<CellProperties<SheetDocumentNode[]>> | Node<CellProperties<SheetDocumentNode[]>>[] {
    const { positionRect, properties, data } = this;

    const display = this.getDisplayText();
    if (!data.value || !Array.isArray(data.value) || !display) {
      return new FixBoxNode(positionRect, properties);
    }

    return new FixBoxNode(positionRect, properties).add(
      new EmbeddedEditorRenderNode(displayDocument(data.value, display), positionRect, properties),
    );
  }

  /** Extracts plain text from the rich-text document. */
  getDisplayText(): string {
    return formatCellText(extractRichText(this.data.value), this.properties.format, this.context.cellFormatLocale);
  }
}

// Project the text section only into the render document. Keep the original runs and their attributes.
function displayDocument(document: SheetDocumentNode[], display: string): SheetDocumentNode[] {
  const source = extractRichText(document);
  if (source === display) return document;
  const index = source ? display.indexOf(source) : -1;
  const prefix = index < 0 ? display : display.slice(0, index);
  const suffix = index < 0 ? '' : display.slice(index + source.length);
  let first: SheetDocumentNode | undefined;
  let last: SheetDocumentNode | undefined;
  const visit = (node: SheetDocumentNode): void => {
    if (typeof node.text === 'string') {
      first ??= node;
      last = node;
    } else node.content?.forEach(visit);
  };
  document.forEach(visit);
  const project = (node: SheetDocumentNode): SheetDocumentNode => {
    if (typeof node.text === 'string') {
      const text = (node === first ? prefix : '') + (index < 0 ? '' : node.text) + (node === last ? suffix : '');
      return text === node.text ? node : { ...node, text };
    }
    return node.content ? { ...node, content: node.content.map(project) } : node;
  };
  return document.map(project);
}
