import { computeLineBounds } from './DocLayoutGeometry';
import {
  compareCursor,
  DocCursorPos,
  docCursorToPoint,
  docPathsEqual,
  docPointToCursor,
  DocTextRange,
  findDocNavigationLine,
  getCursorXOffset,
  getCharTextOffset,
  isCollapsed,
  isTextNode,
  normalizeSelection,
  resolveDocNodeId,
  RichDocNode,
  RichTextBlockFlowRegistry,
  type LayoutLine,
  type LayoutSnapshot,
  type DocBlockHorizontalViewport,
  type RichTextBlockLayoutProvider,
  type RichTextChar,
  type RichTextLine,
} from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type DocBlockLayout } from './DocLayoutCache';

// ---------------------------------------------------------------------------
// Layout snapshot types
// ---------------------------------------------------------------------------

/** Materialized layout for a subset of top-level document blocks. */
export interface BlockLayoutSnapshot {
  /** Line snapshot containing only the materialized block ranges. */
  readonly snapshot: LayoutSnapshot;
  /** Block records for the materialized blocks, using full-document indexes. */
  readonly blocks: readonly DocBlockLayout[];
}

/** Vertical positioning strategy for a laid-out document frame. */
export type DocVerticalAlign = 'top' | 'center' | 'bottom';

/** Positions measured content within the remaining vertical space. */
export function resolveDocVerticalInset(remaining: number, align: DocVerticalAlign): number {
  if (align === 'top' || remaining <= 0) return 0;
  return align === 'bottom' ? remaining : remaining / 2;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// DocLayoutEngine
// ---------------------------------------------------------------------------

/**
 * Converts between DocCursorPos (path + char offset) and pixel coordinates
 * (relative to the editor box top-left corner), using rich-text block measurements.
 *
 * Mirrors the Y-positioning formula used by the document render layout so that
 * cursor positions align with rendered glyphs.
 */
@Injectable()
export class DocLayoutEngine {
  readonly #blockFlowRegistry: RichTextBlockFlowRegistry;

  /** DI token for resolving DocLayoutEngine. */
  public static readonly symbol: symbol = Symbol.for('DocLayoutEngine');

  public constructor(
    @Inject(RichTextBlockFlowRegistry.symbol)
    blockFlowRegistry: RichTextBlockFlowRegistry,
  ) {
    this.#blockFlowRegistry = blockFlowRegistry;
  }

  // -----------------------------------------------------------------------
  // buildSnapshot
  // -----------------------------------------------------------------------

  /**
   * Build a LayoutSnapshot from the current blockManager state.
   *
   * Prerequisites: callers must add all document paragraphs to `blockManager`
   * before building the snapshot.
   *
   * @param doc            The current RichDocNode[] being edited.
   * @param blockManager   Layout provider that already holds the paragraph blocks.
   * @param editorWidth    Total pixel width of the editor box (including padding).
   * @param editorHeight   Total pixel height of the editor box (including padding).
   * @param cellPadding    Padding on each side (default 4).
   * @param verticalAlign  Vertical positioning strategy (default center for embedded cell editors).
   */
  public buildSnapshot(
    doc: RichDocNode[],
    blockManager: RichTextBlockLayoutProvider,
    editorWidth: number,
    editorHeight: number,
    cellPadding: number = 4,
    verticalAlign: DocVerticalAlign = 'center',
    horizontalAlign: 'left' | 'center' | 'right' = 'left',
  ): LayoutSnapshot {
    const contentWidth = Math.max(0, editorWidth - cellPadding * 2);
    const linesPerPara: RichTextLine[][] = blockManager.calculateLayoutPerParagraph(contentWidth);

    // Flatten to compute baselines shared by content and cursor render nodes.
    const flatLines: RichTextLine[] = linesPerPara.flat();

    let currentLineTop = this.#getFirstLineTop(flatLines, editorHeight, cellPadding, verticalAlign, doc);

    const allLines: LayoutLine[] = [];

    for (let paraIndex = 0; paraIndex < linesPerPara.length; paraIndex++) {
      const paraLines = linesPerPara[paraIndex];
      currentLineTop += this.#blockFlowRegistry.before(doc[paraIndex]);

      for (let li = 0; li < paraLines.length; li++) {
        const line = paraLines[li];
        const lineBox = getLineBox(line);
        const currentY = getLineBaselineY(currentLineTop, line);
        const freeWidth = Math.max(0, contentWidth - line.width);
        const lineX = cellPadding + (horizontalAlign === 'right' ? freeWidth : horizontalAlign === 'center' ? freeWidth / 2 : 0);
        const lineParts = splitLineByTextNode(line, paraIndex, doc[paraIndex]);
        lineParts.forEach((part) => {
          allLines.push({
            textNodePath: part.textNodePath,
            charStartOffset: part.charStartOffset,
            chars: part.chars,
            x: lineX + part.xOffset,
            y: currentY,
            height: lineBox.lineHeight,
            fontAscent: lineBox.ascent,
            fontDescent: lineBox.descent,
            cursorXOffsets: buildCursorXOffsets(part.chars),
            ...(part.chars.every((char) => char.lineBreak) ? { editable: false } : {}),
          });
        });
        if (lineParts.length === 0) {
          const fallbackPath = getFirstTextNodePath(doc[paraIndex], paraIndex);
          allLines.push({
            textNodePath: fallbackPath,
            charStartOffset: 0,
            chars: [],
            x: lineX,
            y: currentY,
            height: lineBox.lineHeight,
            fontAscent: lineBox.ascent,
            fontDescent: lineBox.descent,
            cursorXOffsets: [0],
          });
        }
        currentLineTop += lineBox.lineHeight;
      }
      currentLineTop += this.#blockFlowRegistry.resolve({
        node: doc[paraIndex],
        index: paraIndex,
        blockCount: doc.length,
      });
    }

    return { lines: allLines };
  }

  /**
   * Builds a snapshot for selected top-level document blocks.
   *
   * The returned lines keep their full-document text paths, but only the
   * requested blocks are materialized. Callers supply each block's document
   * Y-position from a block-height index.
   */
  public buildSnapshotForBlocks(
    doc: RichDocNode[],
    blockManager: RichTextBlockLayoutProvider,
    blockIndexes: readonly number[],
    blockTops: readonly number[],
    editorWidth: number,
    cellPadding: number = 4,
  ): BlockLayoutSnapshot {
    const contentWidth = Math.max(0, editorWidth - cellPadding * 2);
    const linesPerBlock: RichTextLine[][] = blockManager.calculateLayoutPerParagraph(contentWidth);
    const allLines: LayoutLine[] = [];
    const blocks: DocBlockLayout[] = [];

    for (let localBlockIndex = 0; localBlockIndex < blockIndexes.length; localBlockIndex++) {
      const blockIndex = blockIndexes[localBlockIndex];
      const blockTop = blockTops[localBlockIndex] ?? 0;
      const blockLines = linesPerBlock[localBlockIndex] ?? [];
      const lineStart = allLines.length;
      const inset = this.#blockFlowRegistry.before(doc[blockIndex]);
      let currentLineTop = blockTop + inset;

      for (let lineIndex = 0; lineIndex < blockLines.length; lineIndex++) {
        const line = blockLines[lineIndex];
        const lineBox = getLineBox(line);
        const currentY = getLineBaselineY(currentLineTop, line);
        const lineParts = splitLineByTextNode(line, blockIndex, doc[blockIndex]);
        lineParts.forEach((part) => {
          allLines.push({
            textNodePath: part.textNodePath,
            charStartOffset: part.charStartOffset,
            chars: part.chars,
            x: cellPadding + part.xOffset,
            y: currentY,
            height: lineBox.lineHeight,
            fontAscent: lineBox.ascent,
            fontDescent: lineBox.descent,
            cursorXOffsets: buildCursorXOffsets(part.chars),
            ...(part.chars.every((char) => char.lineBreak) ? { editable: false } : {}),
          });
        });
        if (lineParts.length === 0) {
          allLines.push({
            textNodePath: getFirstTextNodePath(doc[blockIndex], blockIndex),
            charStartOffset: 0,
            chars: [],
            x: cellPadding,
            y: currentY,
            height: lineBox.lineHeight,
            fontAscent: lineBox.ascent,
            fontDescent: lineBox.descent,
            cursorXOffsets: [0],
          });
        }
        currentLineTop += lineBox.lineHeight;
      }

      const lineEnd = allLines.length;
      const blockLineBounds = computeLineBounds(allLines.slice(lineStart, lineEnd), blockTop);
      const flowHeight =
        inset +
        computeBlockFlowHeight(blockLines, blockLineBounds.height) +
        this.#blockFlowRegistry.resolve({
          node: doc[blockIndex],
          index: blockIndex,
          blockCount: doc.length,
        });
      blocks.push({
        id: resolveDocNodeId(doc[blockIndex], [blockIndex]),
        index: blockIndex,
        lineStart,
        lineEnd,
        rect: blockLineBounds,
        flowHeight,
      });
    }

    return { snapshot: { lines: allLines }, blocks };
  }

  #getFirstLineTop(
    lines: RichTextLine[],
    editorHeight: number,
    cellPadding: number,
    verticalAlign: DocVerticalAlign,
    doc: readonly RichDocNode[],
  ): number {
    if (verticalAlign === 'top') return cellPadding;
    const totalHeight =
      computeBlockFlowHeight(lines, 0) +
      doc.reduce(
        (height, node, index) => height + this.#blockFlowRegistry.before(node) + this.#blockFlowRegistry.resolve({ node, index, blockCount: doc.length }),
        0,
      );
    return cellPadding + resolveDocVerticalInset(editorHeight - cellPadding * 2 - totalHeight, verticalAlign);
  }

  // -----------------------------------------------------------------------
  // cursorToPoint
  // -----------------------------------------------------------------------

  /**
   * Convert a DocCursorPos to pixel coordinates relative to the editor box
   * top-left corner.
   *
   * Returns the position of the cursor bar's horizontal anchor (i.e. the x at
   * which to draw the vertical cursor line, and the y passed to drawCursor),
   * plus the line height needed to size the cursor bar.
   */
  public cursorToPoint(
    pos: DocCursorPos,
    snapshot: LayoutSnapshot,
  ): { x: number; y: number; height: number; ascent?: number; descent?: number } {
    return docCursorToPoint(pos, snapshot);
  }

  // -----------------------------------------------------------------------
  // pointToCursor
  // -----------------------------------------------------------------------

  /**
   * Convert a pixel position (relative to the editor box top-left) to the
   * nearest DocCursorPos.
   *
   * Used for click-to-position-cursor and drag-selection.
   */
  public pointToCursor(px: number, py: number, snapshot: LayoutSnapshot): DocCursorPos {
    return docPointToCursor(px, py, snapshot);
  }

  // -----------------------------------------------------------------------
  // findLineIndex
  // -----------------------------------------------------------------------

  /**
   * Returns the index into `snapshot.lines` for the line containing `pos`.
   * Returns 0 if not found.
   */
  public findLineIndex(pos: DocCursorPos, snapshot: LayoutSnapshot): number {
    return findDocNavigationLine(pos, snapshot);
  }

  // -----------------------------------------------------------------------
  // getSelectionRects
  // -----------------------------------------------------------------------

  /**
   * Compute canvas-space rectangles for a non-collapsed DocTextRange.
   *
   * @param sel       The current DocTextRange (anchor + head).
   * @param snapshot  Layout snapshot from buildSnapshot.
   * @param originX   Absolute canvas X of the editor box top-left.
   * @param originY   Absolute canvas Y of the editor box top-left.
   * @returns Array of {x,y,width,height} rectangles in canvas coordinates.
   */
  public getSelectionRects(
    sel: DocTextRange,
    snapshot: LayoutSnapshot,
    originX: number,
    originY: number,
  ): { x: number; y: number; width: number; height: number }[] {
    if (isCollapsed(sel)) return [];
    const { start, end } = normalizeSelection(sel);
    const rects: { x: number; y: number; width: number; height: number }[] = [];
    let horizontalViewports: Map<number, DocBlockHorizontalViewport> | undefined;
    for (const block of snapshot.blocks ?? []) {
      if (block.horizontalViewport && block.index !== undefined) {
        (horizontalViewports ??= new Map()).set(block.index, block.horizontalViewport);
      }
    }

    for (const [lineIndex, line] of snapshot.lines.entries()) {
      const lineStartPos: DocCursorPos = {
        path: line.textNodePath,
        offset: line.charStartOffset,
      };
      const lineEndPos: DocCursorPos = {
        path: line.textNodePath,
        offset: getCharTextOffset(line, line.chars.length),
      };

      // Line is entirely after selection end — done
      if (compareCursor(lineStartPos, end) > 0) break;
      // Line is entirely before selection start — skip
      if (compareCursor(lineEndPos, start) < 0) continue;

      // Highlight start offset on this line
      let hlStart = line.charStartOffset;
      if (docPathsEqual(line.textNodePath, start.path) && start.offset > line.charStartOffset) {
        hlStart = start.offset;
      }

      // Highlight end offset on this line
      let hlEnd = lineEndPos.offset;
      if (docPathsEqual(line.textNodePath, end.path) && end.offset < hlEnd) {
        hlEnd = end.offset;
      }

      // Compute X pixel positions by summing char widths
      const boundaryIndex = (offset: number): number => {
        const index = line.chars.findIndex((_char, charIndex) => getCharTextOffset(line, charIndex) >= offset);
        return index < 0 ? line.chars.length : index;
      };
      const startCount = boundaryIndex(hlStart);
      const startX = line.x + getCursorXOffset(line, startCount);

      const endCount = boundaryIndex(hlEnd);
      const endX = line.x + getCursorXOffset(line, endCount);

      const nextLine = snapshot.lines[lineIndex + 1];
      const separatorSelected =
        nextLine &&
        !docPathsEqual(line.textNodePath.slice(0, -1), nextLine.textNodePath.slice(0, -1)) &&
        compareCursor(lineEndPos, start) >= 0 &&
        compareCursor(lineEndPos, end) < 0;
      if (hlEnd <= hlStart && !separatorSelected) continue;
      const width = Math.abs(endX - startX) + (separatorSelected ? Math.max(6, line.fontAscent * 0.6) : 0);
      const rectTop = originY + line.y - line.fontAscent;

      const viewport = horizontalViewports?.get(line.textNodePath[0]);
      const left = Math.min(startX, endX);
      const visibleLeft = viewport ? Math.max(0, left) : left;
      const visibleRight = viewport ? Math.min(viewport.width, left + width) : left + width;
      if (viewport && visibleRight <= visibleLeft) continue;
      rects.push({
        x: originX + visibleLeft,
        y: rectTop,
        width: visibleRight - visibleLeft,
        height: line.height,
      });
    }

    return rects;
  }
}



function computeBlockFlowHeight(lines: readonly RichTextLine[], visualHeight: number): number {
  if (lines.length === 0) return visualHeight;
  return lines.reduce((height, line) => height + getLineBox(line).lineHeight, 0);
}

function getLineBaselineY(lineTop: number, line: RichTextLine): number {
  const lineBox = getLineBox(line);
  return lineTop + lineBox.leadingTop + lineBox.ascent;
}

function getLineBox(line: RichTextLine) {
  if (line.lineBox) return line.lineBox;
  const ascent = line.fontAscent;
  const descent = line.fontDescent ?? Math.max(0, line.height - line.fontAscent);
  const lineHeight = Math.max(line.height, ascent + descent);
  return {
    ascent,
    descent,
    lineGap: 0,
    contentHeight: line.height,
    lineHeight,
    leadingTop: 0,
    leadingBottom: Math.max(0, lineHeight - line.height),
  };
}

interface LayoutLinePart {
  readonly textNodePath: number[];
  readonly charStartOffset: number;
  readonly chars: RichTextChar[];
  readonly xOffset: number;
}

function splitLineByTextNode(
  line: RichTextLine,
  paraIndex: number,
  paragraph: RichDocNode | undefined,
): LayoutLinePart[] {
  const parts: LayoutLinePart[] = [];
  let currentPart: LayoutLinePart | undefined;
  let xOffset = 0;

  line.chars.forEach((char) => {
    const textNodeIndex = char.textNodeIndex ?? getFirstTextNodeIndex(paragraph);
    const textNodePath = [paraIndex, textNodeIndex];
    const charStartOffset = char.textNodeOffset ?? 0;

    if (
      !currentPart ||
      !docPathsEqual(currentPart.textNodePath, textNodePath) ||
      currentPart.chars[0]?.bidiLevel !== char.bidiLevel ||
      currentPart.charStartOffset + currentPart.chars.reduce((length, item) => length + item.char.length, 0) !==
        charStartOffset
    ) {
      currentPart = {
        textNodePath,
        charStartOffset,
        chars: [],
        xOffset:
          char.visualX !== undefined && (char.bidiLevel ?? 0) % 2 === 1
            ? char.visualX + char.width
            : char.visualX ?? xOffset,
      };
      parts.push(currentPart);
    }

    currentPart.chars.push(char);
    if (char.visualX !== undefined) {
      // Parts retain source order but use their visual left edge as the origin.
      (currentPart as { xOffset: number }).xOffset = Math.min(currentPart.xOffset, char.visualX);
    }
    xOffset += char.width;
  });

  return parts;
}

function buildCursorXOffsets(chars: RichTextChar[]): number[] {
  if (chars[0]?.visualX !== undefined) {
    const left = Math.min(...chars.map((char) => char.visualX ?? 0));
    const rtl = (chars[0].bidiLevel ?? 0) % 2 === 1;
    return [
      ...chars.map((char) => (char.visualX ?? 0) - left + (rtl ? char.width : 0)),
      (chars.at(-1)!.visualX ?? 0) - left + (rtl ? 0 : chars.at(-1)!.width),
    ];
  }
  const offsets = [0];
  chars.reduce((cursorX, char) => {
    const nextX = cursorX + char.width;
    offsets.push(nextX);
    return nextX;
  }, 0);
  return offsets;
}

function getFirstTextNodePath(paragraph: RichDocNode | undefined, paraIndex: number): number[] {
  return [paraIndex, getFirstTextNodeIndex(paragraph)];
}

function getFirstTextNodeIndex(paragraph: RichDocNode | undefined): number {
  const content = paragraph?.content;
  if (!Array.isArray(content)) return 0;
  const index = content.findIndex(isTextNode);
  return index >= 0 ? index : 0;
}
