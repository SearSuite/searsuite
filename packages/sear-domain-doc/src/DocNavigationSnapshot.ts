import { type RichTextBlockBox, type RichTextChar } from './RichTextLayout';

/** One measured text fragment supplied by a presentation or host. */
export interface LayoutLine {
  /** Non-editable prefix outside the text hit range, relative to the first run. */
  readonly marker?: { readonly label: string; readonly offset: number; readonly font: string };

  textNodePath: number[];
  charStartOffset: number;
  chars: RichTextChar[];
  x: number;
  y: number;
  height: number;
  fontAscent: number;
  /** Measured descent, when supplied by the layout owner. */
  fontDescent?: number;
  cursorXOffsets?: number[];
  /** Atomic fragments paint layout but do not expose editable text caret stops. */
  editable?: boolean;
}

/** Horizontal viewport of a compound document block with intrinsic content geometry. */
export interface DocBlockHorizontalViewport {
  readonly width: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly offsetX: number;
}

/** Derived navigation data; independent of a renderer or measurement service. */
export interface LayoutSnapshot {
  lines: LayoutLine[];
  /** Shared block layout records; box X is document-local and box Y is relative to rect.y. */
  blocks?: readonly {
    readonly index?: number;
    readonly rect: { readonly y: number };
    readonly boxes?: readonly RichTextBlockBox[];
    readonly horizontalViewport?: DocBlockHorizontalViewport;
  }[];
}
