import type { ScrollIntent } from './ScrollPlugin';

/** A platform may distinguish native pinch gestures from keyboard zoom. */
export abstract class ScrollGestureAdapter {
  public static readonly symbol = Symbol.for('ScrollGestureAdapter');
  public abstract mount(target: unknown): () => void;
  public abstract pinchScale(input: ScrollIntent): number | undefined;
}
