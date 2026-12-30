import { type CoordinatePoint } from '@searsuite/sear-render-context';
import type { DragPlugin } from '@searsuite/sear-render-cursor';
import { PointerCapture, type PointerCaptureHandlers, type PointerCapturePoint } from '@searsuite/sear-render-input';

/** Gives a mounted Sheet its own pointer capture lifetime and local view coordinates. */
export class EmbeddedSheetPointerCapture extends PointerCapture {
  #map: ((view: CoordinatePoint) => CoordinatePoint | undefined) | undefined;
  #stop: (() => void) | undefined;

  readonly #host: DragPlugin | undefined;
  readonly #owner = Symbol('embeddedSheet');

  public constructor(host: DragPlugin | undefined) {
    super();
    this.#host = host;
  }

  public override get supportsCapture(): boolean {
    return this.#host?.supportsCapture === true;
  }

  public bindCoordinates(map: (view: CoordinatePoint) => CoordinatePoint | undefined): void {
    this.#map = map;
  }

  public start(handlers: PointerCaptureHandlers): () => void {
    this.stop();
    if (!this.#host) return () => {};
    const convert = (event: PointerCapturePoint): PointerCapturePoint | undefined => {
      const view = this.#map?.(event.view);
      return view && { ...event, view };
    };
    const stop = this.#host.start({
      owner: this.#owner,
      onMove: (event) => {
        const local = convert(event);
        if (local) handlers.onMove?.(local);
      },
      onCancel: () => {
        this.#stop = undefined;
        handlers.onCancel?.();
      },
      onRelease: (event) => {
        this.#stop = undefined;
        const local = convert(event);
        if (local) handlers.onRelease(local);
        else handlers.onCancel?.();
      },
    });
    this.#stop = stop;
    return () => {
      if (this.#stop === stop) this.stop();
    };
  }

  public stop(): void {
    this.#stop?.();
    this.#stop = undefined;
  }
}
