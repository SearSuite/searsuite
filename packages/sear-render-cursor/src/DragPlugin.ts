import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform, RenderFrameScheduler } from '@searsuite/sear-foundation-platform';
import { PointerCapture, type PointerCapturePoint } from '@searsuite/sear-render-input';
import { CursorPlugin } from './CursorPlugin';
import type { PointerPosition } from './PointerPlugin';
import type { CursorToken } from './CursorToken';

/** Compares gesture distances in logical view units, including a scaled world projection. */
export function dragThresholdReached(start: PointerPosition, point: PointerPosition, distance: number, scale = 1): boolean {
  return Math.hypot(point.x - start.x, point.y - start.y) * scale >= distance;
}

/** Signed per-frame scroll amount for one eligible viewport axis. */
export function dragEdgeDelta(value: number, start: number, end: number, band = 24, step = 12): number {
  return value < start + band ? -step : value > end - band ? step : 0;
}

/** Callbacks dispatch typed commands owned by the feature. Only a release can commit a drag. */
export interface DragSession {
  /** Feature identity used to route frame and cursor requests to this gesture. */
  readonly owner: string | symbol;
  /** Optional cursor claim held until the gesture ends. */
  readonly cursor?: { readonly token: CursorToken; readonly priority: number };
  /** A host that already delivers a captured pointer stream can drive the session manually. */
  readonly capture?: boolean;
  /** Native pointer identifier used by hosts that capture individual pointers. */
  readonly pointerId?: number;
  /** Dispatch the owner's next edge-scroll command, if this feature supports scrolling. */
  readonly onFrame?: () => void;
  /** Update the feature's preview from a captured movement. */
  readonly onMove?: (point: PointerCapturePoint) => void;
  /** Commit the gesture at the final captured point. */
  readonly onRelease?: (point: PointerCapturePoint) => void;
  /** Discard the preview on cancellation, replacement or teardown. */
  readonly onCancel: () => void;
}

interface ActiveDrag {
  readonly id: symbol;
  readonly input: DragSession;
  frame?: RenderFrameScheduler;
  releaseCapture?: () => void;
  releaseCursor?: () => void;
  token?: CursorToken;
}

const StartDragCommand = defineCommand<'presentation', symbol, void>('presentation.drag.start');
const FinishDragCommand = defineCommand<'presentation', {
  readonly id: symbol;
  readonly cancelled: boolean;
}, boolean>('presentation.drag.finish');
const DragCursorCommand = defineCommand<'presentation', {
  readonly id: symbol;
  readonly token: CursorToken;
}, void>('presentation.drag.cursor');
const DragFrameCommand = defineCommand<'presentation', {
  readonly id: symbol;
  readonly pending: boolean;
}, void>('presentation.drag.frame');

/** A single owner for pointer capture and its transient cursor on each presentation. */
@Injectable()
export class DragPlugin extends PresentationPlugin {
  /** DI token for the editor-local DragPlugin. */
  public static readonly symbol = Symbol.for('DragPlugin');
  readonly #commands: PresentationCommandBus;
  readonly #cursor: Pick<CursorPlugin, 'claim'>;
  readonly #capture: PointerCapture | undefined;
  readonly #platform: Platform | undefined;
  // Callbacks belong to the feature binding. Commands carry only the session identifier.
  readonly #bindings = new Map<symbol, DragSession>();
  #active: ActiveDrag | undefined;

  /** Connect the gesture owner to presentation commands and optional capture and frame services. */
  public constructor(
    @Inject(PresentationCommandBus.symbol) commands: PresentationCommandBus,
    @Inject(CursorPlugin.symbol) cursor: Pick<CursorPlugin, 'claim'>,
    @Inject(PointerCapture.symbol, { optional: true }) capture?: PointerCapture,
    @Inject(Platform.symbol, { optional: true }) platform?: Platform,
  ) {
    super(new PluginKey('DragPlugin'));
    this.#commands = commands;
    this.#cursor = cursor;
    this.#capture = capture;
    this.#platform = platform;
  }

  protected onInitialize(): () => void {
    const lifecycle = new EditorLifecycleStack();
    lifecycle.add(this.#commands.register(StartDragCommand, (session) => this.#start(session)));
    lifecycle.add(this.#commands.register(FinishDragCommand, ({ id, cancelled }) => this.#finish(id, cancelled)));
    lifecycle.add(this.#commands.register(DragCursorCommand, ({ id, token }) => {
      if (this.#active?.id === id) this.#setCursor(this.#active, token);
    }));
    lifecycle.add(this.#commands.register(DragFrameCommand, ({ id, pending }) => {
      if (this.#active?.id !== id) return;
      const frame = this.#active.frame;
      if (pending) frame?.request();
      else frame?.cancel();
    }));
    lifecycle.add(() => this.#capture?.stop());
    lifecycle.add(() => {
      if (this.#active) this.#finish(this.#active.id, true);
    });
    return () => lifecycle.dispose();
  }

  /** Identity of the active gesture owner, if any. */
  public get owner(): string | symbol | undefined {
    return this.#active?.input.owner;
  }

  /** Whether the host can keep delivering input outside the presentation surface. */
  public get supportsCapture(): boolean {
    return this.#capture?.supportsCapture === true;
  }

  /** Replace any previous drag, notifying its owner before attaching the next one. */
  public start(input: DragSession): () => void {
    if (this.disposed) throw new SearError('Drag plugin has been disposed.');
    const id = Symbol('DragSession');
    this.#bindings.set(id, Object.freeze({ ...input }));
    try {
      this.#commands.run(StartDragCommand, id);
    } finally {
      this.#bindings.delete(id);
    }
    return () => {
      if (this.#active?.id === id) this.#commands.run(FinishDragCommand, { id, cancelled: false });
    };
  }

  #start(id: symbol): void {
    const input = this.#bindings.get(id);
    if (!input) throw new SearError('Unknown drag session.');
    if ((typeof input.owner !== 'symbol' && (typeof input.owner !== 'string' || !input.owner.trim()))
      || typeof input.onCancel !== 'function') throw new SearError('A drag requires an owner and a cancellation handler.');
    if (this.#active) this.#finish(this.#active.id, true);
    if (this.#active) throw new SearError('A new drag started during cancellation.');
    const active: ActiveDrag = { id, input };
    this.#active = active;
    try {
      if (input.onFrame && this.#platform) {
        active.frame = new RenderFrameScheduler(this.#platform, input.onFrame);
      }
      if (input.cursor) this.#setCursor(active, input.cursor.token);
      if (input.capture !== false && this.#capture?.supportsCapture) {
        const stop = this.#capture.start({
          ...(input.pointerId === undefined ? {} : { pointerId: input.pointerId }),
          onMove: (point) => {
            if (this.#active !== active) return;
            try {
              input.onMove?.(point);
            } catch (error) {
              if (this.#active === active) this.cancel();
              throw error;
            }
          },
          onRelease: (point) => {
            if (this.#active !== active) return;
            const ended = this.#commands.run(FinishDragCommand, { id: active.id, cancelled: false });
            if (ended.result) input.onRelease?.(point);
          },
          onCancel: () => {
            if (this.#active === active) this.cancel();
          },
        });
        if (this.#active === active) active.releaseCapture = stop;
        else stop();
      }
    } catch (error) {
      this.#finish(active.id, true);
      throw error;
    }
  }

  /** Coalesces edge-scroll requests. A session can never advance a replacement's preview. */
  public requestFrame(owner: string | symbol): void {
    const active = this.#active;
    if (active?.input.owner === owner && active.frame && !active.frame.pending)
      this.#commands.run(DragFrameCommand, { id: active.id, pending: true });
  }

  /** Cancel a pending frame only if it belongs to the supplied owner. */
  public cancelFrame(owner: string | symbol): void {
    const active = this.#active;
    if (active?.input.owner === owner && active.frame?.pending)
      this.#commands.run(DragFrameCommand, { id: active.id, pending: false });
  }

  /** Changes only the active owner's token, e.g. while crossing an invalid drop target. */
  public setCursor(owner: string | symbol, token: CursorToken): void {
    const active = this.#active;
    if (!active || active.input.owner !== owner || !active.input.cursor || active.token === token) return;
    this.#commands.run(DragCursorCommand, { id: active.id, token });
  }

  #setCursor(active: ActiveDrag, token: CursorToken): void {
    if (!active.input.cursor) return;
    const previous = active.releaseCursor;
    active.releaseCursor = this.#cursor.claim({ key: active.input.owner, priority: active.input.cursor.priority, token });
    active.token = token;
    previous?.();
  }

  /** End the active gesture without committing its preview. */
  public cancel(): void {
    const active = this.#active;
    if (active) this.#commands.run(FinishDragCommand, { id: active.id, cancelled: true });
  }

  #finish(id: symbol, cancelled: boolean): boolean {
    const active = this.#active;
    if (active?.id !== id) return false;
    this.#active = undefined;
    const cleanup = new EditorLifecycleStack();
    if (cancelled) cleanup.add(() => active.input.onCancel());
    if (active.releaseCursor) cleanup.add(active.releaseCursor);
    if (active.releaseCapture) cleanup.add(active.releaseCapture);
    if (active.frame) cleanup.add(() => active.frame?.destroy());
    cleanup.dispose();
    return true;
  }
}
