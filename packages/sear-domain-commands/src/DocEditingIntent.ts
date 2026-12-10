import { type DocCursorDirection } from './DocCommand';

/** Logical or measured boundary used by document navigation and deletion. */
export const DocNavigationGranularity = {
  Grapheme: 'grapheme',
  Word: 'word',
  Line: 'line',
  Paragraph: 'paragraph',
  Document: 'document',
  Page: 'page',
} as const;
/** Supported document navigation boundaries. */
export type DocNavigationGranularity = (typeof DocNavigationGranularity)[keyof typeof DocNavigationGranularity];
/** Semantic cursor movement without platform key names. */
export interface DocNavigationIntent {
  readonly direction: DocCursorDirection;
  readonly granularity?: DocNavigationGranularity;
  readonly shiftKey?: boolean;
  /** Host viewport height used only for measured page movement. */
  readonly pageHeight?: number;
}
/** Logical direction for deletion. */
export const DocDeleteDirection = { Backward: 'backward', Forward: 'forward' } as const;
/** Supported deletion directions. */
export type DocDeleteDirection = (typeof DocDeleteDirection)[keyof typeof DocDeleteDirection];
/** Semantic content deletion; an existing nonempty selection takes precedence. */
export interface DocDeleteIntent {
  readonly direction: DocDeleteDirection;
  readonly granularity?: DocNavigationGranularity;
}
