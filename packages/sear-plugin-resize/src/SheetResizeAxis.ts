/** A logical Sheet dimension axis. */
export const SheetResizeAxis = { Row: 'row', Column: 'col' } as const;
export type SheetResizeAxis = (typeof SheetResizeAxis)[keyof typeof SheetResizeAxis];
