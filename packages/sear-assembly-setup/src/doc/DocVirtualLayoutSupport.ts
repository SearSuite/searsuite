import { type collectDocBlockSplice } from '@searsuite/sear-assembly-core';
import {
  type DocCursorPos,
  type DocSelectionState,
  type RichDocNode,
  type RichTextParagraphLayoutDefaults,
} from '@searsuite/sear-domain-doc';
import { DocLayoutCache, DocPageMap, type DocBlockLayout, type DocVerticalAlign } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type DocEditorContentRect, type DocEditorViewport } from './DocEditorContracts';

export type {
  DocVirtualLayoutRenderPhase,
  DocVirtualLayoutSummary,
  DocVirtualLayoutTimingSummary,
} from './DocViewContracts';

/** A document point and its intended vertical position within the logical viewport. */
export interface DocVerticalViewportAnchor {
  readonly documentY: number;
  readonly viewportY: number;
}

/** A stable position inside a document block, carried across layout and height correction passes. */
export interface DocVerticalBlockAnchor {
  readonly index: number;
  readonly fraction: number;
  readonly viewportY: number;
}

export interface DocVirtualLayoutInput {
  readonly splice?: ReturnType<typeof collectDocBlockSplice>;
  readonly editedIndexes?: readonly number[];
  readonly previewIndexes?: readonly number[];
  /** Visible blocks in a floating presentation whose original positions may be outside the viewport. */
  readonly retainedBlockIndexes?: readonly number[] | undefined;
  readonly contentRect: DocEditorContentRect;
  readonly viewport: DocEditorViewport;
  readonly verticalAnchor?: DocVerticalBlockAnchor;
  readonly document: readonly RichDocNode[];
  readonly selection: DocSelectionState;
  readonly cursorVisible: boolean;
  readonly verticalAlign: DocVerticalAlign;
  /** Default text measurement font used for runs without an inline font override. */
  readonly font?: string | undefined;
  readonly paragraphLayoutDefaults?: RichTextParagraphLayoutDefaults;
  /** Reflow blocks whose layout cache must be refreshed; null means the change cannot be localized safely. */
  readonly reflowBlockIds?: ReadonlySet<DocBlockLayout['id']> | null;
  /** Repaint blocks whose cached line styles can be refreshed without reflow measurement. */
  readonly repaintBlockIds?: ReadonlySet<DocBlockLayout['id']>;
}

export interface DocVirtualLayoutResult {
  readonly layoutCache: DocLayoutCache;
  readonly pageMap: DocPageMap;
  readonly visibleBlocks: readonly DocBlockLayout[];
  readonly documentRect: PositionRectProps;
  readonly cursorX: number;
  readonly cursorY: number;
  readonly composingCaretPixelOffset: number;
  readonly anchoredScrollY?: number;
}

export function formatMaterializedIndexes(indexes: readonly number[]): string {
  if (indexes.length <= 24) return indexes.join(',');
  const head = indexes.slice(0, 12).join(',');
  const tail = indexes.slice(indexes.length - 12).join(',');
  return `${head},...,${tail}`;
}

export function compareNumericIndex(left: number, right: number): number {
  return left - right;
}

export type { DocCursorPos, DocEditorViewport };
