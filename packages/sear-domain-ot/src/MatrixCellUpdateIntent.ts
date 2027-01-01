/** Distinguishes ordinary replacement from edits that preserve independently owned cell state. */
export const MatrixCellUpdateIntent = {
  Formatting: 'formatting',
  Relocation: 'relocation',
} as const;

export type MatrixCellUpdateIntent = (typeof MatrixCellUpdateIntent)[keyof typeof MatrixCellUpdateIntent];
