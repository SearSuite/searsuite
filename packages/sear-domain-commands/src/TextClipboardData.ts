/** Raw native clipboard formats; adapters transfer data without interpreting document semantics. */
export interface TextClipboardData {
  readonly formats: Readonly<Record<string, string>>;
}
