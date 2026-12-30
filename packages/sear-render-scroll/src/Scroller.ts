import type { ScrollPublisher } from './ScrollManager';

/**
 * Base class for host scroll adapters.
 *
 * Concrete scrollers own platform scroll surfaces while ScrollManager owns the
 * platform-neutral viewport state.
 */
export abstract class Scroller {
  /** DI token for resolving the active scroller adapter. */
  public static readonly symbol: symbol = Symbol.for('Scroller');

  /** DI token used by hosts that provide a scroller container. */
  public static readonly ContainerSymbol: symbol = Symbol.for('Scroller.Container');

  /** Reads the mounted viewport before saved offsets are clamped. Detached surfaces can use the configured size. */
  public readViewportSize?(): { readonly width: number; readonly height: number } | undefined;

  /** Connects normalized input to viewport commands and returns an unsubscribe function. */
  public abstract getPublisher(): ScrollPublisher;
}
