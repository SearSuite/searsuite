import { type CoordinatePoint, projectViewToWorld } from '@searsuite/sear-render-context';
import { SearError } from '@searsuite/sear-foundation-error';

/** World-space origin and magnification of the visible board. */
export interface BoardCameraState extends CoordinatePoint {
  /** View units per world unit. A value of one preserves world dimensions. */
  readonly zoom: number;
}

/** An unscaled camera positioned at the world origin. */
export const defaultBoardCamera: BoardCameraState = Object.freeze({ x: 0, y: 0, zoom: 1 });

/** A free world-space origin with cursor-anchored zoom. */
export class BoardCamera {
  /** Minimum and maximum magnification accepted by the camera and its zoom contribution. */
  public static readonly limits = Object.freeze({ minScale: 0.1, maxScale: 4 });
  #state: BoardCameraState;
  /** Start with a validated copy of the saved camera state or the default origin. */
  public constructor(state: BoardCameraState = defaultBoardCamera) {
    this.#state = this.#validate(state);
  }

  /** Return a detached snapshot for viewport queries and session persistence. */
  public read(): BoardCameraState {
    return { ...this.#state };
  }

  /** Translate a movement in view units to the corresponding change in world origin. */
  public pan(delta: CoordinatePoint): void {
    const origin = projectViewToWorld(delta, this.#state, this.#state.zoom);
    this.#state = this.#validate({ ...origin, zoom: this.#state.zoom });
  }

  /** Change scale while keeping the world point under the view anchor stationary. */
  public zoom(scale: number, anchor: CoordinatePoint): void {
    if (!Number.isFinite(scale) || scale <= 0) throw new SearError('Invalid Board zoom.', { scale });
    const zoom = Math.max(BoardCamera.limits.minScale, Math.min(BoardCamera.limits.maxScale, scale));
    const world = projectViewToWorld(anchor, this.#state, this.#state.zoom);
    const origin = projectViewToWorld({ x: -anchor.x, y: -anchor.y }, world, zoom);
    this.#state = this.#validate({ ...origin, zoom });
  }

  #validate(state: BoardCameraState): BoardCameraState {
    if (![state.x, state.y, state.zoom].every(Number.isFinite) || state.zoom < BoardCamera.limits.minScale || state.zoom > BoardCamera.limits.maxScale)
      throw new SearError('Invalid Board camera.', { state });
    return Object.freeze({ ...state });
  }
}
