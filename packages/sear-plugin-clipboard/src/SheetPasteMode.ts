/** Selects which structured clipboard channels are applied by a paste command. */
export enum SheetPasteMode {
  All = 'all',
  Values = 'values',
  /** Transfers cell contents while leaving formatting owners and merge geometry unchanged. */
  Content = 'content',
  /** Applies contents and registered format owners without changing geometry or generic cell styles. */
  ContentAndOwnerFormats = 'contentAndOwnerFormats',
  Formats = 'formats',
}

/** A content host may bind one mode to prevent unsupported clipboard state changes. */
export const SheetClipboardPasteModeSymbol = Symbol('SheetClipboardPasteMode');
