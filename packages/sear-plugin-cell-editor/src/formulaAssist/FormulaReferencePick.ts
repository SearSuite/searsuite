import type { Point } from '@searsuite/sear-foundation-rect';

import type { PickedReferenceKind } from './formatPickedReference';

/** Transient formula draft retained while a workbook mounts another sheet. */
export interface FormulaEditDraft {
  readonly cell: Point;
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  /** Start of the last pointer reference when the caret still follows it. */
  readonly pickedReferenceStart?: number;
  readonly autoClosingParentheses?: readonly number[];
}

/** Optional workbook-owned bridge for references picked on another sheet. */
export abstract class FormulaReferencePickService {
  public static readonly symbol = Symbol.for('FormulaReferencePickService');
  public abstract hasPendingPick(): boolean;
  public abstract pick(start: Point, end: Point, kind?: PickedReferenceKind): void;
  public abstract cancelPendingPick(): void;
}
