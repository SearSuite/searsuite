/** Selects which structured clipboard channels are applied by a paste command. */
export enum SheetPasteMode {
  All = 'all',
  Values = 'values',
  /** Preserves cell contents while leaving formatting owners and merge geometry unchanged. */
  Content = 'content',
  Formats = 'formats',
}

/** A content host may bind one mode to prevent unsupported clipboard state changes. */
export const SheetClipboardPasteModeSymbol = Symbol('SheetClipboardPasteMode');
