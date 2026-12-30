import type { CursorToken } from './CursorToken';

/** Host adapter for the winning token of one presentation's CursorPlugin. */
export abstract class CursorEngine {
  /** DI token for resolving the editor's output adapter. */
  public static readonly symbol: symbol = Symbol.for('CursorEngine');

  /** Attaches this adapter to its host surface. */
  abstract mount(target: unknown): void;
  /** Presents a logical token using the host pointer. */
  abstract apply(token: CursorToken): void;
  /** Releases this adapter and restores the host's previous cursor. */
  abstract unmount(): void;
}
