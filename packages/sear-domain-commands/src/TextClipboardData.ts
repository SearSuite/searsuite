/** Raw native clipboard formats; adapters transfer data without interpreting document semantics. */
export interface TextClipboardData {
  /** Optional structured channel to publish alongside native event formats on asynchronous hosts. */
  readonly portableFormat?: string;
  readonly formats: Readonly<Record<string, string>>;
}
