import { dragEdgeDelta, type DragPlugin, type DragSession } from '@searsuite/sear-render-cursor';
import { type PointerCapturePoint } from '@searsuite/sear-render-input';
import { type SheetMoveRange } from '@searsuite/sear-assembly-plugin';
import { type SheetAxisDragDestination, type SheetDragAxis } from '@searsuite/sear-plugin-selection';
import { type AxisInsertionGeometry, resolveAxisInsertionBoundary } from './resolveAxisInsertionBoundary';

/** Local input phases shared by complete-axis move gestures. */
export const AxisReorderDragAction = {
  Update: 'update',
  Release: 'release',
  Cancel: 'cancel',
  Tick: 'tick',
} as const;

/** Inputs from a captured pointer or the edge-scroll animation frame. */
export type AxisReorderDragInput =
  | { readonly action: typeof AxisReorderDragAction.Update | typeof AxisReorderDragAction.Release; readonly point: PointerCapturePoint }
  | { readonly action: typeof AxisReorderDragAction.Cancel | typeof AxisReorderDragAction.Tick };

/** The host's measured axis and pointer position in its current viewport. */
export interface AxisReorderProjection {
  readonly geometry: AxisInsertionGeometry;
  readonly coordinate: number;
  readonly viewportCoordinate: number;
  readonly viewportStart: number;
  readonly viewportEnd: number;
}

/** Connects shared gesture mechanics to the renderer and the owning editor's mutation boundary. */
export interface AxisReorderDragHost<Context> {
  readonly owner: string;
  readonly drag: DragPlugin;
  readonly cursor: NonNullable<DragSession['cursor']>;
  project(context: Context, axis: SheetDragAxis, point: PointerCapturePoint): AxisReorderProjection | undefined;
  scrollBy(context: Context, axis: SheetDragAxis, delta: number): void;
  invalidate(): void;
  commit(context: Context, destination: SheetAxisDragDestination): void | Promise<void>;
  onError(error: unknown): void;
  /** Routes local inputs through the owning editor's typed command bus. */
  dispatch(input: AxisReorderDragInput): void;
}

interface AxisReorderSession<Context> {
  readonly context: Context;
  destination: SheetAxisDragDestination;
  pointer: PointerCapturePoint;
}

/** Shares pointer capture, insertion preview, edge scrolling and cancellation for axis reordering. */
export class AxisReorderDrag<Context> {
  #session: AxisReorderSession<Context> | undefined;
  #stopCapture: (() => void) | undefined;
  #destroyed = false;

  public constructor(private readonly host: AxisReorderDragHost<Context>) {}

  /** Current visual destination, including the immutable host source supplied at start. */
  public get preview(): Readonly<Pick<AxisReorderSession<Context>, 'context' | 'destination'>> | undefined {
    return this.#session;
  }

  /** Starts one complete-axis move without writing document data. */
  public start(context: Context, axis: SheetDragAxis, source: SheetMoveRange, point: PointerCapturePoint): void {
    if (this.#destroyed) return;
    this.cancel();
    const session = { context, destination: { source, axis, before: source.start[axis] }, pointer: { ...point, view: { ...point.view } } };
    this.#session = session;
    const dispatch = (input: AxisReorderDragInput) => {
      if (this.#session === session) this.#dispatch(input);
    };
    this.#stopCapture = this.host.drag.start({
      owner: this.host.owner,
      cursor: this.host.cursor,
      onFrame: () => dispatch({ action: AxisReorderDragAction.Tick }),
      onMove: (point) => dispatch({ action: AxisReorderDragAction.Update, point }),
      onRelease: (point) => dispatch({ action: AxisReorderDragAction.Release, point }),
      onCancel: () => dispatch({ action: AxisReorderDragAction.Cancel }),
    });
    this.host.invalidate();
    this.host.drag.requestFrame(this.host.owner);
  }

  /** Applies host-routed local input. A release is the only phase that can commit a move. */
  public apply(input: AxisReorderDragInput): void {
    if (!this.#session) return;
    switch (input.action) {
      case AxisReorderDragAction.Update:
        this.#update(input.point, true);
        break;
      case AxisReorderDragAction.Release:
        this.#release(input.point);
        break;
      case AxisReorderDragAction.Cancel:
        this.cancel();
        break;
      case AxisReorderDragAction.Tick:
        this.#tick();
        break;
    }
  }

  /** Releases capture and the insertion guide without committing a document operation. */
  public cancel(): boolean {
    return this.#clear(true);
  }

  /** Releases an unmounted owner's transient state without requesting another frame. */
  public destroy(): void {
    this.#destroyed = true;
    this.#clear(false);
  }

  #clear(invalidate: boolean): boolean {
    if (!this.#session) return false;
    this.#session = undefined;
    this.#stopCapture?.();
    this.#stopCapture = undefined;
    if (invalidate) this.host.invalidate();
    return true;
  }

  #dispatch(input: AxisReorderDragInput): void {
    this.host.dispatch(input);
  }

  #update(point: PointerCapturePoint, invalidate: boolean): void {
    const session = this.#session;
    if (!session) return;
    const projection = this.host.project(session.context, session.destination.axis, point);
    if (!projection) {
      this.cancel();
      return;
    }
    const before = resolveAxisInsertionBoundary(projection.geometry, projection.coordinate);
    session.pointer = { ...point, view: { ...point.view } };
    if (before === session.destination.before) return;
    session.destination = { ...session.destination, before };
    if (invalidate) this.host.invalidate();
  }

  #release(point: PointerCapturePoint): void {
    this.#update(point, false);
    const session = this.#session;
    if (!session) return;
    this.cancel();
    const { context, destination } = session;
    const { source, axis, before } = destination;
    if (before >= source.start[axis] && before <= source.end[axis] + 1) return;
    try {
      const completion = this.host.commit(context, destination);
      if (completion) void completion.catch((error) => this.host.onError(error));
    } catch (error) {
      this.host.onError(error);
    }
  }

  #tick(): void {
    const session = this.#session;
    if (!session) return;
    const { context, destination, pointer } = session;
    const projection = this.host.project(context, destination.axis, pointer);
    if (!projection) {
      this.cancel();
      return;
    }
    const delta = dragEdgeDelta(projection.viewportCoordinate, projection.viewportStart, projection.viewportEnd);
    if (delta) {
      this.host.scrollBy(context, destination.axis, delta);
      this.#update(pointer, true);
    }
    this.host.drag.requestFrame(this.host.owner);
  }
}
