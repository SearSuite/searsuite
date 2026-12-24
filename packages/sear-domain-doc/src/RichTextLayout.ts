import { type RichTextInlineStyle } from './RichTextInlineStyleRegistry';

/** Paint parameters for a resolved, axis-aligned border segment. */
export interface RichTextBorderStroke {
  readonly color: string;
  readonly width: number;
  readonly dash: readonly number[];
  readonly double?: boolean;
  readonly slanted?: boolean;
}

/** A block-local box surrounding laid-out rich text, independent of a drawing backend. */
export interface RichTextBlockBox {
  /** Optional content container path for navigation within this layout box. */
  readonly contentPath?: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly backgroundColor?: string;
  readonly borderColor?: string;
  readonly borderWidth?: number;
  /** Draws a segment from the top-left to the bottom-right of this box. */
  readonly borderStroke?: RichTextBorderStroke;
  /** Interprets borderWidth in host-view units when enabled, independent of document zoom. */
  readonly borderWidthInViewUnits?: boolean;
  /** Omitted edges are enabled; adjacent boxes can assign a shared edge to one owner. */
  readonly borderEdges?: {
    readonly top?: boolean;
    readonly right?: boolean;
    readonly bottom?: boolean;
    readonly left?: boolean;
  };
}

/** Measured inline character/token used by rich-text line wrapping. */
export type RichTextChar = {
  char: string;
  width: number;
  height: number;
  fontAscent: number;
  fontDescent?: number;
  fontLineGap?: number;
  style?: RichTextInlineStyle;
  /** Direct child index of the source text node within its paragraph. */
  textNodeIndex?: number;
  /** Character offset within the source text node. */
  textNodeOffset?: number;
  /** Measured interval between paragraph tab stops, before line-relative placement. */
  tabStopWidth?: number;
  /** A registered inline atom that ends the visual line without ending its paragraph. */
  lineBreak?: boolean;
  /** Resolved Unicode embedding level; odd levels advance right to left. */
  bidiLevel?: number;
  /** Base embedding level of the containing paragraph. */
  bidiParagraphLevel?: number;
  /** Visual left edge within the wrapped line, independent from source order. */
  visualX?: number;
};

/** Flow metrics for one rich-text line. */
export interface RichTextLineBox {
  readonly ascent: number;
  readonly descent: number;
  readonly lineGap: number;
  readonly contentHeight: number;
  readonly lineHeight: number;
  readonly leadingTop: number;
  readonly leadingBottom: number;
}

/** One laid-out rich-text line with aggregate dimensions. */
export type RichTextLine = {
  chars: RichTextChar[];
  width: number;
  height: number;
  /** Max measured font ascent across all chars on this line; used for stable vertical centering. */
  fontAscent: number;
  /** Max measured font descent across all chars on this line. */
  fontDescent?: number;
  /** Plugin-resolved line box used for flow and baseline placement. */
  lineBox?: RichTextLineBox;
};

/** Domain-side contract for services that provide measured rich-text block layout. */
export interface RichTextBlockLayoutProvider {
  /** Updates the transient font used when measuring unstyled text. */
  setBaseFont?(font: string): void;
  calculateLayoutPerParagraph(width: number): RichTextLine[][];
}
