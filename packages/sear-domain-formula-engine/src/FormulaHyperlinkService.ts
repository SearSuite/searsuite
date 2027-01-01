/** Host policy for validating and normalizing hyperlink targets. */
export interface FormulaHyperlinkService {
  normalizeTarget(target: string): string | undefined;
  /** Opt in to primary-modifier clicks for a validated target. Otherwise selection owns the gesture. */
  canOpenWithModifier?(target: string): boolean;
  /** Opens a validated target in the host; omitted by non-interactive hosts. */
  openTarget?(target: string): void;
}
