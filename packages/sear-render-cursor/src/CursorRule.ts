import type { CursorToken } from './CursorToken';
import type { PointerHit, PointerPosition } from './PointerPlugin';

interface CursorContribution {
  readonly key: string | symbol;
  readonly priority: number;
}

/** A temporary interaction claim, independent of the current pointer hit. */
export interface CursorClaim extends CursorContribution {
  readonly token: CursorToken;
}

/** Cursor-only decoration cannot override interaction geometry. */
export type CursorRule<P extends PointerPosition = PointerPosition> =
  | (CursorClaim & { readonly test: (position: P, hit: PointerHit | undefined) => boolean })
  | (CursorContribution & { readonly resolve: (position: P, hit: PointerHit | undefined) => CursorToken | undefined });
