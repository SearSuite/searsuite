/** Context for following physical records during insertions and deletions. */
export interface FormulaReferenceShiftOptions {
  /** Keep the lock markers but follow the referenced cells through structural edits. */
  readonly trackTargets?: boolean;
  /** Localized shifts affect only references contained in the perpendicular band. */
  readonly band?: { axis: 'row' | 'column'; start: number; end: number };
  /** Resolve a qualified name against the formula's stable sheet bindings. */
  readonly isLocalSheet?: (name: string) => boolean;
}
