import { type CoordinatePoint, projectViewToWorld } from '@searsuite/sear-render-context';
import { SearError } from '@searsuite/sear-foundation-error';

export interface BoardCameraState extends CoordinatePoint {
  readonly zoom: number;
}

export const defaultBoardCamera: BoardCameraState = Object.freeze({ x: 0, y: 0, zoom: 1 });

/** A free world-space origin with cursor-anchored zoom. */
export class BoardCamera {
  #state: BoardCameraState;
  public constructor(state: BoardCameraState = defaultBoardCamera) {
    this.#state = this.#validate(state);
  }

  public read(): BoardCameraState {
    return { ...this.#state };
  }

  public pan(delta: CoordinatePoint): void {
    const origin = projectViewToWorld(delta, this.#state, this.#state.zoom);
    this.#state = this.#validate({ ...origin, zoom: this.#state.zoom });
  }

  public zoom(scale: number, anchor: CoordinatePoint): void {
    if (!Number.isFinite(scale) || scale <= 0) throw new SearError('Invalid Board zoom.', { scale });
    const zoom = Math.max(0.1, Math.min(4, scale));
    const world = projectViewToWorld(anchor, this.#state, this.#state.zoom);
    const origin = projectViewToWorld({ x: -anchor.x, y: -anchor.y }, world, zoom);
    this.#state = this.#validate({ ...origin, zoom });
  }

  #validate(state: BoardCameraState): BoardCameraState {
    if (![state.x, state.y, state.zoom].every(Number.isFinite) || state.zoom < 0.1 || state.zoom > 4)
      throw new SearError('Invalid Board camera.', { state });
    return Object.freeze({ ...state });
  }
}
