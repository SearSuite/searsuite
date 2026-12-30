import { ScrollGestureAdapter } from './ScrollGestureAdapter';
import {
  PluginKey, PresentationContributions, PresentationPlugin, type PresentationContribution,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform, PlatformEventName, type PlatformViewOffset } from '@searsuite/sear-foundation-platform';
import { SearError } from '@searsuite/sear-foundation-error';

/** Platform inputs retain their units until the receiving viewport supplies the line and page sizes. */
export const ScrollUnit = { Pixel: 0, Line: 1, Page: 2 } as const;
export type ScrollUnit = (typeof ScrollUnit)[keyof typeof ScrollUnit];

/** Logical coordinates are local to the presentation, independent of its current scroll offsets. */
export interface ScrollIntent {
  readonly position: PlatformViewOffset;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly unit: ScrollUnit;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly pinchScale?: number | undefined;
  readonly touch?: boolean;
}

/** Returning false lets an outer viewport handle an unconsumed gesture. */
export interface ScrollRegion extends PresentationContribution {
  readonly zoom?: boolean;
  readonly contains?: (position: PlatformViewOffset) => boolean;
  readonly onScroll: (intent: ScrollIntent) => boolean;
}

/** Converts input units using the dimensions of the region that actually handles the gesture. */
export function scrollUnitSize(unit: ScrollUnit, line: number, page: number): number {
  return unit === ScrollUnit.Line ? line : unit === ScrollUnit.Page ? page : 1;
}

interface WheelSample {
  readonly clientX?: number;
  readonly clientY?: number;
  readonly deltaX?: number;
  readonly deltaY?: number;
  readonly deltaMode?: ScrollUnit;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly defaultPrevented?: boolean;
  preventDefault?(): void;
}

/** Offers one scroll event to the highest-priority matching region, then to its parents. */
@Injectable()
export class ScrollPlugin extends PresentationPlugin<{ readonly target: unknown }> {
  public static readonly symbol = Symbol.for('ScrollPlugin');
  readonly #platform: Platform;
  readonly #gestures: ScrollGestureAdapter | undefined;
  readonly #regions = new PresentationContributions<ScrollRegion>(() => this.#syncListener());
  #releaseGestures: (() => void) | undefined;
  #target: unknown;
  #stop: (() => void) | undefined;

  public constructor(
    @Inject(Platform.symbol) platform: Platform,
    @Inject(ScrollGestureAdapter.symbol, { optional: true }) gestures?: ScrollGestureAdapter,
  ) {
    super(new PluginKey('ScrollPlugin'));
    this.#platform = platform;
    this.#gestures = gestures;
  }

  protected onInitialize({ target }: { readonly target: unknown }): () => void {
    this.#target = target;
    this.#syncListener();
    return () => {
      this.#regions.clear();
      this.#target = undefined;
      this.#syncListener();
    };
  }

  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#regions.enforceRegistrationBoundary(assertWrite);
  }

  /** Registers a viewport, including child regions drawn inside another editor. */
  public register(region: ScrollRegion): () => void {
    if (this.disposed) throw new SearError('Scroll plugin has been disposed.');
    return this.#regions.register(region);
  }

  /** Route horizontal input through nested viewports, yielding at the edge or on vertical movement. */
  public registerHorizontal(
    key: string | symbol,
    priority: number,
    scroll: (point: PlatformViewOffset, delta: number, unit: ScrollUnit) => boolean,
  ): () => void {
    return this.register({
      key,
      priority,
      onScroll: (input) => {
        const { deltaX, deltaY, shiftKey } = input;
        const delta = shiftKey && deltaX === 0 ? deltaY : Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : 0;
        return delta !== 0 && scroll(input.position, delta, input.unit);
      },
    });
  }

  /** Route normalized wheel, touch or forwarded input without bypassing the viewport's command. */
  public dispatch(input: ScrollIntent): boolean {
    if (!Number.isFinite(input.deltaX) || !Number.isFinite(input.deltaY)) return false;
    for (const region of this.#regions.ordered) {
      if (region.contains && !region.contains(input.position)) continue;
      if (region.onScroll(input)) return true;
    }
    return false;
  }

  #unmountGestures(): void {
    const release = this.#releaseGestures;
    this.#releaseGestures = undefined;
    release?.();
  }

  #syncListener(): void {
    const target = this.#target;
    const regions = this.#regions.ordered;
    if (target == null || !regions.length) {
      const stop = this.#stop;
      this.#stop = undefined;
      try {
        this.#unmountGestures();
      } finally {
        stop?.();
      }
      return;
    }
    if (regions.some((region) => region.zoom)) this.#releaseGestures ??= this.#gestures?.mount(target);
    else this.#unmountGestures();
    if (this.#stop) return;
    try {
      const stop = this.#platform.addEventListener(target, PlatformEventName.Wheel, (event) => {
        const wheel = event as WheelSample;
        if (!wheel || wheel.defaultPrevented) return;
        const platform = this.#platform;
        let position: PlatformViewOffset | undefined;
        const sample: ScrollIntent = {
          // Resolve the host offset once, and only if a feature needs the pointer.
          get position() {
            if (position) return position;
            const offset = platform.readViewOffset(target);
            return position = { x: (wheel.clientX ?? 0) - offset.x, y: (wheel.clientY ?? 0) - offset.y };
          },
          unit: wheel.deltaMode ?? ScrollUnit.Pixel,
          deltaX: wheel.deltaX ?? 0,
          deltaY: wheel.deltaY ?? 0,
          shiftKey: wheel.shiftKey === true,
          ctrlKey: wheel.ctrlKey === true,
          metaKey: wheel.metaKey === true,
        };
        const pinchScale = sample.ctrlKey && this.#releaseGestures ? this.#gestures?.pinchScale(sample) : undefined;
        if (!this.dispatch(pinchScale === undefined ? sample : { ...sample, pinchScale })) return;
        wheel.preventDefault?.();
      }, { capture: true });
      this.#stop = stop;
    } catch (error) {
      this.#unmountGestures();
      throw error;
    }
  }
}
