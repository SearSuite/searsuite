import { SearError } from '@searsuite/sear-foundation-error';
import { RenderContext } from '@searsuite/sear-render-context';

import { createFontDescriptor, TextShaper } from '@searsuite/sear-render-metrics';

import { type ClipRegion } from './Node';
import { RenderNode } from './RenderNode';
import { type NodeProperties } from './types';
import {
  type SheetCellTextStyle,
  createGeneralNumberDisplayCandidates,
  SheetHorizontalAlignment,
  SheetVerticalAlignment,
} from '@searsuite/sear-domain-cell-types';

import { RichDocNode as RichTextContentNode, computeFirstBaselineY, paraText } from '@searsuite/sear-domain-doc';
import { Platform } from '@searsuite/sear-foundation-platform';
import { type Container } from '@searsuite/sear-foundation-di';
import { type SheetConfig } from '@searsuite/sear-assembly-config';

/** Converts a cell indent level to a horizontal inset in logical pixels. */
export function getSheetTextIndentInsets(indent: number | undefined, align: SheetHorizontalAlignment | undefined, width: number) {
  const pixels = Math.min(width, Math.max(0, indent ?? 0) * 8);
  if (align === SheetHorizontalAlignment.Center) return { start: 0, end: 0 };
  return align === SheetHorizontalAlignment.Right ? { start: 0, end: pixels } : { start: pixels, end: 0 };
}

/** Scene node that renders plain text derived from string or rich-text content. */
export class TextNode<T extends NodeProperties> extends RenderNode<T> {
  /** Text value rendered by this node. */
  public readonly value: string | RichTextContentNode;
  /** Text draws above the box background by default. */
  public depth: number = 1;
  #measuredWidth: number | null = null;

  /** Returns measured text width once attached, otherwise the declared width. */
  public override get width(): number {
    return this.#measuredWidth ?? super.width;
  }

  /**
   * Constructs a text node and measures its width against the active render context.
   * @param value - Text or rich-text value to render.
   * @param positionRect - Initial node bounds.
   * @param properties - Render properties inherited from the parent cell.
   */
  constructor(
    value: string | RichTextContentNode,
    positionRect: ConstructorParameters<typeof RenderNode>[0],
    properties: Partial<T>,
    runtime?: Container,
  ) {
    // Committed rich text can arrive as structured nodes; flatten to plain text for display.
    const normalizedValue: string | RichTextContentNode = Array.isArray(value) ? value.map(paraText).join('\n') : value;
    value = normalizedValue;

    super(
      positionRect && properties.textOverflowWidth !== undefined
        ? { ...positionRect, width: properties.textOverflowWidth }
        : positionRect,
      properties,
    );
    this.depth = (properties.depth ?? 0) + 1;
    this.value = value || '';
    if (runtime) this.bindRuntime(runtime);
  }

  /** Measures text after the node is attached to its editor-local scene runtime. */
  protected override onRuntimeBound(): void {
    if (typeof this.value !== 'string' && typeof this.value !== 'number') return;
    const textShaper = this.resolveRuntime<TextShaper>(TextShaper.symbol);
    const config = this.configEngine.getDefaultConfig() as Partial<SheetConfig>;
    const font = createSheetCellFont(config, this.properties.textStyle);
    this.#measuredWidth = textShaper.shape({ text: String(this.value), font }).width;
  }

  /**
   * Draws text inside the parent node using the parent's alignment and padding.
   * @param context - Render context receiving text commands.
   * @param clipRegion - Optional clipping region inherited from render strategies.
   */
  public drawScene(context: RenderContext, clipRegion?: ClipRegion): void {
    if (this.properties.hideText) return;
    if (!this.parentKey) throw new SearError('TextNode must have a parentKey');

    const parent = this.dataStorage.get(this.parentKey);
    if (!parent) {
      this.resolveRuntime<Platform>(Platform.symbol).warn('TextNode drawScene skipped: parent node is missing.', {
        parentKey: this.parentKey,
        nodeName: this.name,
      });
      return;
    }

    // if (!parent) throw new SearError('Parent node not found');
    const { x, y, width, height, horizontalAlign, verticalAlign } = parent;
    const indent = getSheetTextIndentInsets(this.properties.textStyle?.indent, horizontalAlign, width);
    const contentInsetStart = (this.properties.contentInsetStart ?? 0) + indent.start;
    const contentInsetEnd = (this.properties.contentInsetEnd ?? 0) + indent.end;
    const config = this.configEngine.getDefaultConfig() as Partial<SheetConfig>;
    const cellPadding = config.cellPadding ?? 4;
    const sheetCellFont = createSheetCellFont(config, this.properties.textStyle);

    context.save();

    if (clipRegion) {
      if (Array.isArray(clipRegion)) {
        if (clipRegion.length >= 3) {
          context.beginPath();
          context.moveTo(clipRegion[0][0], clipRegion[0][1]);
          for (let i = 1; i < clipRegion.length; i++) {
            context.lineTo(clipRegion[i][0], clipRegion[i][1]);
          }
          context.closePath();
          context.clip();
        }
      } else {
        context.beginPath();
        context.rect(clipRegion.x, clipRegion.y, clipRegion.width, clipRegion.height);
        context.clip();
      }
    }
    if (this.properties.textOverflowWidth !== undefined) {
      context.beginPath();
      context.rect(x, y, this.properties.textOverflowWidth, height);
      context.clip();
    }
    if (contentInsetEnd) {
      context.beginPath();
      context.rect(x, y, Math.max(0, width - contentInsetEnd), height);
      context.clip();
    }

    if (typeof this.value === 'string' || typeof this.value === 'number') {
      const textShaper = this.resolveRuntime<TextShaper>(TextShaper.symbol);
      const availableWidth = Math.max(0, width - 2 * cellPadding - contentInsetStart - contentInsetEnd);
      const textStyle = this.properties.textStyle;
      const textColor = this.properties.textColor ?? textStyle?.color;
      if (textColor) context.setFillStyle(textColor);
      if (textStyle?.wrap) {
        context.beginPath();
        context.rect(x, y, width, height);
        context.clip();
        context.setFont(sheetCellFont);
        const measure = (text: string) => textShaper.shape({ text, font: sheetCellFont });
        const lines = wrapCellText(String(this.value), availableWidth, text => measure(text).width);
        const metrics = measure('M');
        const lineHeight = Math.max(metrics.height, (textStyle.fontSize ?? config.sheetCellFontSize ?? 10) * 1.2);
        const blockHeight = lines.length * lineHeight;
        const top = verticalAlign === SheetVerticalAlignment.Bottom ? height - blockHeight - 2
          : verticalAlign === SheetVerticalAlignment.Top ? 2 : (height - blockHeight) / 2;
        let baseline = y + Math.max(0, top) + (metrics.fontAscent ?? metrics.height);
        for (const line of lines) {
          if (baseline - lineHeight > y + height) break;
          const remaining = availableWidth - measure(line).width;
          const inset = horizontalAlign === SheetHorizontalAlignment.Center ? remaining / 2
            : horizontalAlign === SheetHorizontalAlignment.Right ? remaining : 0;
          const lineX = x + cellPadding + contentInsetStart + inset;
          context.fillText(line, lineX, baseline);
          drawCellTextDecorations(context, textStyle, lineX, baseline, measure(line).width, metrics.fontAscent ?? metrics.height);
          baseline += lineHeight;
        }
        context.restore();
        return;
      }
      const lines = String(this.value).split('\n');
      if (lines.length > 1) {
        const verticalPadding = 2;
        const fontSize = Math.max(
          6,
          Math.min(textStyle?.fontSize ?? config.sheetCellFontSize ?? 10, (height - verticalPadding * 2) / (lines.length * 1.2)),
        );
        const multilineFont = createSheetCellFont(config, { ...textStyle, fontSize });
        context.setFont(multilineFont);
        const ascent = textShaper.shape({ text: lines[0] || ' ', font: multilineFont }).fontAscent ?? fontSize;
        const lineHeight = Math.min(fontSize * 1.2, (height - verticalPadding * 2) / lines.length);
        lines.forEach((line, index) => {
          const metrics = textShaper.shape({ text: line, font: multilineFont });
          let lineX = x + cellPadding + contentInsetStart;
          if (horizontalAlign === SheetHorizontalAlignment.Center) lineX += (availableWidth - metrics.width) / 2;
          else if (horizontalAlign === SheetHorizontalAlignment.Right)
            lineX = Math.max(lineX, x + width - cellPadding - contentInsetEnd - metrics.width);
          const baseline = y + verticalPadding + ascent + index * lineHeight;
          context.fillText(line, lineX, baseline, availableWidth);
          drawCellTextDecorations(context, textStyle, lineX, baseline, Math.min(metrics.width, availableWidth), ascent);
        });
        context.restore();
        return;
      }
      const fittedText = fitGeneralNumber(
        String(this.value),
        this.properties.fitNumberValue,
        availableWidth,
        sheetCellFont,
        textShaper,
      );
      const text = expandFillCharacter(
        fittedText,
        this.properties.textFillCharacter,
        availableWidth,
        sheetCellFont,
        textShaper,
      );
      const metrics = textShaper.shape({
        text,
        font: sheetCellFont,
      });

      let textX = x + cellPadding + contentInsetStart;
      if (horizontalAlign === SheetHorizontalAlignment.Center) {
        textX = x + cellPadding + contentInsetStart + (availableWidth - metrics.width) / 2;
      } else if (horizontalAlign === SheetHorizontalAlignment.Right) {
        textX = Math.max(
          x + cellPadding + contentInsetStart,
          x + width - cellPadding - contentInsetEnd - metrics.width,
        );
      }

      const fontAscent = metrics.fontAscent ?? metrics.height;
      const lineHeight = metrics.height;
      const textY = computeSheetCellBaselineY(
        verticalAlign ?? SheetVerticalAlignment.Center,
        height,
        cellPadding,
        fontAscent,
        lineHeight,
        y,
      );

      context.setFont(sheetCellFont);
      if (contentInsetStart || contentInsetEnd) context.fillText(text, textX, textY, availableWidth);
      else context.fillText(text, textX, textY);
      drawCellTextDecorations(context, textStyle, textX, textY, metrics.width, fontAscent);
    }

    context.restore();
  }

  /** Text nodes do not draw separate hit regions; the parent box owns hit testing. */
  public drawHit(context: RenderContext): void {}

  /** Text nodes are cleared through their parent box dirty region. */
  public clear(context: RenderContext): void {}
}

function drawCellTextDecorations(context: RenderContext, style: SheetCellTextStyle | undefined,
  x: number, baseline: number, width: number, ascent: number): void {
  if (!style?.underline && !style?.strikethrough) return;
  context.beginPath();
  const thickness = Math.max(1, ascent / 12);
  if (style.underline) context.rect(x, baseline + thickness, width, thickness);
  if (style.strikethrough) context.rect(x, baseline - ascent * 0.35, width, thickness);
  context.fill();
}

function fitGeneralNumber(
  fallback: string,
  value: number | undefined,
  availableWidth: number,
  font: string,
  textShaper: TextShaper,
): string {
  if (value === undefined) return fallback;
  const candidates = createGeneralNumberDisplayCandidates(value);
  return candidates.find((candidate) => textShaper.shape({ text: candidate, font }).width <= availableWidth) ?? '#';
}

function expandFillCharacter(
  text: string,
  fillCharacter: string | undefined,
  availableWidth: number,
  font: string,
  textShaper: TextShaper,
): string {
  if (!fillCharacter || !text.includes(fillCharacter)) return text;
  const textWidth = textShaper.shape({ text, font }).width;
  const fillWidth = textShaper.shape({ text: fillCharacter, font }).width;
  if (fillWidth <= 0 || textWidth >= availableWidth) return text;
  const repeatCount = 1 + Math.floor((availableWidth - textWidth) / fillWidth);
  return text.replace(fillCharacter, fillCharacter.repeat(repeatCount));
}

function computeSheetCellBaselineY(
  verticalAlign: SheetVerticalAlignment,
  boxHeight: number,
  cellPadding: number,
  fontAscent: number,
  lineHeight: number,
  offsetY: number,
): number {
  if (verticalAlign === SheetVerticalAlignment.Center) {
    return computeFirstBaselineY(boxHeight, cellPadding, fontAscent, lineHeight, offsetY);
  }
  const descent = Math.max(0, lineHeight - fontAscent);
  if (verticalAlign === SheetVerticalAlignment.Bottom) return offsetY + boxHeight - cellPadding - descent;
  return offsetY + cellPadding + fontAscent;
}

/** Break at word boundaries when possible, including for text without spaces. */
export function wrapCellText(text: string, width: number, measure: (text: string) => number): string[] {
  return text.split(/\r\n?|\n/).flatMap(paragraph => {
    const lines: string[] = [];
    let line = '';
    for (const token of paragraph.match(/\s+|[^\s]+/gu) ?? []) {
      if (line && measure(line + token) > width) {
        lines.push(line.trimEnd());
        line = '';
        if (!token.trim()) continue;
      }
      if (measure(token) <= width) {
        line += token;
        continue;
      }
      for (const character of token) {
        if (line && measure(line + character) > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
    return lines;
  });
}

/** Resolves the font from the Sheet defaults and optional cell text style. */
export function createSheetCellFont(config: Partial<SheetConfig>, style?: SheetCellTextStyle): string {
  const descriptor = createFontDescriptor({
    fontSize: style?.fontSize ?? config.sheetCellFontSize ?? 10,
    fontFamily: style?.fontFamily ? JSON.stringify(style.fontFamily) : config.sheetCellFontFamily ?? 'sans-serif',
  });
  return (style?.italic ? 'italic ' : '') + (style?.bold ? 'bold ' : '') + descriptor;
}
