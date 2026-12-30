import type { CursorToken } from './CursorToken';
import type { PointerHit, PointerPosition } from './PointerPlugin';

interface CursorContribution {
  /** Identify a cursor contribution within this presentation. */
  readonly key: string | symbol;
  /** Higher priorities win when multiple rules or claims apply. */
  readonly priority: number;
}

/** A temporary interaction claim, independent of the current pointer hit. */
export interface CursorClaim extends CursorContribution {
  /** Cursor to keep active for the lifetime of the claim. */
  readonly token: CursorToken;
}

/** Cursor-only decoration cannot override interaction geometry. */
export type CursorRule<P extends PointerPosition = PointerPosition> =
  | (CursorClaim & { readonly test: (position: P, hit: PointerHit | undefined) => boolean })
  | (CursorContribution & { readonly resolve: (position: P, hit: PointerHit | undefined) => CursorToken | undefined });
