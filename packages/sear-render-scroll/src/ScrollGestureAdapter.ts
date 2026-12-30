import type { ScrollIntent } from './ScrollPlugin';

/** A platform may distinguish native pinch gestures from keyboard zoom. */
export abstract class ScrollGestureAdapter {
  /** DI token for the editor's platform gesture adapter. */
  public static readonly symbol = Symbol.for('ScrollGestureAdapter');
  /** Observe gestures on the target until the returned cleanup runs. */
  public abstract mount(target: unknown): () => void;
  /** Return a scale factor for native pinch input, or undefined for an ordinary scroll. */
  public abstract pinchScale(input: ScrollIntent): number | undefined;
}
