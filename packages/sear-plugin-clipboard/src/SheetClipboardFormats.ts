import { SHEET_CLIPBOARD_MIME_TYPE, SHEET_CLIPBOARD_PAYLOAD_VERSION, type SheetClipboardPayload, type SheetClipboardStructuredPayload } from './SheetClipboardContracts';

/** Encodes the portable Sheet payload as native clipboard MIME strings. */
export function encodeSheetClipboardFormats(payload: SheetClipboardPayload): Record<string, string> {
  return {
    'text/plain': payload.plainText,
    ...(payload.structured ? { [SHEET_CLIPBOARD_MIME_TYPE]: JSON.stringify(payload.structured) } : {}),
  };
}

/** Reads the Sheet channel when available and falls back to the plain-text channel. */
export function decodeSheetClipboardFormats(formats: Readonly<Record<string, string>>): SheetClipboardPayload | null {
  const plainText = formats['text/plain'] ?? '';
  const raw = formats[SHEET_CLIPBOARD_MIME_TYPE];
  let structured: SheetClipboardStructuredPayload | undefined;
  if (raw) {
    try {
      const value = JSON.parse(raw) as SheetClipboardStructuredPayload;
      if (value?.kind === 'searsuite.sheet-range' && value.version === SHEET_CLIPBOARD_PAYLOAD_VERSION &&
        Array.isArray(value.rows) && value.rows.every(Array.isArray)) structured = value;
    } catch {
      // Invalid structured data may still carry a valid text representation.
    }
  }
  return structured ? { plainText, structured } : plainText ? { plainText } : null;
}
