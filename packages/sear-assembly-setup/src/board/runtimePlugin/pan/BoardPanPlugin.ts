import { ZoomPlugin, ScrollPlugin, ScrollUnit, scrollUnitSize } from '@searsuite/sear-render-scroll';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { ShortcutPlugin, type ShortcutEvent } from '@searsuite/sear-render-input';
import { I18nPlugin } from '@searsuite/sear-render';
import { QueryRegistry, type BoardCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { CursorPlugin, CursorToken, DragPlugin, PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { BoardPanGestureObservation, type BoardPanGestureState, ReadBoardZoomLabelsQuery, BoardPanGesturePhase, HandleBoardPanGestureCommand, PanBoardCameraCommand, ReadBoardCameraQuery } from '../../BoardViewCommands';

interface BoardPanContext {
  readonly commands: BoardCommandBus;
  readonly viewportHeight: () => number;
}

/** Owns the pan modifier, drag anchor and cursor for one Board presentation. */
@Injectable()
export class BoardPanPlugin extends PresentationPlugin<BoardPanContext> {
  public static readonly symbol = Symbol.for('BoardPanPlugin');

  readonly #cursor: CursorPlugin;
  readonly #queries: QueryRegistry;
  readonly #observations: ObservationRegistry;
  readonly #shortcuts: ShortcutPlugin;
  readonly #i18n: I18nPlugin;
  readonly #pointer: PointerPlugin;
  readonly #scroll: ScrollPlugin;
  readonly #zoom: ZoomPlugin;
  readonly #drag: DragPlugin;

  public constructor(
    @Inject(QueryRegistry.symbol) queries: QueryRegistry,
    @Inject(ObservationRegistry.symbol) observations: ObservationRegistry,
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
    @Inject(I18nPlugin.symbol) i18n: I18nPlugin,
    @Inject(CursorPlugin.symbol) cursor: CursorPlugin,
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin,
    @Inject(ScrollPlugin.symbol) scroll: ScrollPlugin,
    @Inject(ZoomPlugin.symbol) zoom: ZoomPlugin,
    @Inject(DragPlugin.symbol) drag: DragPlugin,
  ) {
    super(new PluginKey('BoardPan'));
    this.#queries = queries;
    this.#observations = observations;
    this.#shortcuts = shortcuts;
    this.#i18n = i18n;
    this.#cursor = cursor;
    this.#pointer = pointer;
    this.#scroll = scroll;
    this.#zoom = zoom;
    this.#drag = drag;
  }

  protected onInitialize({ commands, viewportHeight }: BoardPanContext): () => void {
    const releaseLabels = this.#i18n.register({ key: this.key.key, priority: 0, messages: {
      en: { 'board.zoom.in': 'Zoom in', 'board.zoom.out': 'Zoom out' },
      zh: { 'board.zoom.in': '放大', 'board.zoom.out': '缩小' },
    } });
    this.#queries.register(ReadBoardZoomLabelsQuery, () => ({
      zoomIn: this.#i18n.text('board.zoom.in'),
      zoomOut: this.#i18n.text('board.zoom.out'),
    }));
    const releaseScroll = this.#scroll.register({
      key: this.key.key,
      priority: 0,
      zoom: true,
      onScroll: (input) => {
        const units = scrollUnitSize(input.unit, 16, input.unit === ScrollUnit.Page ? viewportHeight() : 0);
        if (input.ctrlKey || input.metaKey) {
          if (!input.deltaY) return true;
          const { zoom } = this.#queries.run(ReadBoardCameraQuery, undefined);
          const factor = input.pinchScale ?? Math.exp(-input.deltaY * units * 0.002);
          this.#zoom.set(zoom * factor, input.position);
        } else {
          commands.run(PanBoardCameraCommand, { x: input.deltaX * units, y: input.deltaY * units });
        }
        return true;
      },
    });
    let ready = false;
    let pan: { pointerId: number; point: CoordinatePoint; release: () => void } | undefined;
    const listeners = new Set<(state: BoardPanGestureState) => void>();
    const snapshot = (): BoardPanGestureState => ({ ready, ...(pan && { pointerId: pan.pointerId }) });
    const publish = () => {
      for (const listener of listeners) listener(snapshot());
    };
    const unregisterPan = this.#observations.register(BoardPanGestureObservation, {
      getSnapshot: snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    const isSpace = (event: ShortcutEvent) => event.code === 'Space' || event.key === ' ';
    const unregisterKeys = this.#shortcuts.register({
      key: this.key.key,
      priority: 20,
      handle: (event) => {
        if (event.key === 'Escape' && (pan || ready)) {
          commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Idle });
          return true;
        }
        if (!isSpace(event)) return false;
        if (!ready && !event.repeat) commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Ready });
        return ready;
      },
      release: (event) => {
        if (ready && (event.release === 'blur' || isSpace(event)))
          commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Idle });
      },
    });
    const unregister = registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key,
      priority: 100,
      token: CursorToken.Grab,
      hit: () => ready || undefined,
    });
    const releasePress = this.#drag.supportsCapture && this.#pointer.registerInput({
      key: this.key.key, target: this.key.key, priority: 100, kind: 'down',
      handle: ({ position, pointerId }) => {
        if (pointerId === undefined || !this.#drag.supportsCapture) return false;
        if (!pan) commands.run(HandleBoardPanGestureCommand, {
          phase: BoardPanGesturePhase.Begin, pointerId, point: position,
        });
        return true;
      },
    });
    commands.register(HandleBoardPanGestureCommand, (input) => {
      switch (input.phase) {
        case BoardPanGesturePhase.Ready:
        case BoardPanGesturePhase.Idle:
          ready = input.phase === BoardPanGesturePhase.Ready;
          if (!ready) {
            pan?.release();
            pan = undefined;
          }
          this.#pointer.refresh();
          publish();
          break;
        case BoardPanGesturePhase.Begin:
          if (![input.point.x, input.point.y].every(Number.isFinite)) return;
          pan?.release();
          pan = {
            pointerId: input.pointerId,
            point: { ...input.point },
            release: this.#drag.start({
              owner: this.key.key,
              pointerId: input.pointerId,
              onMove: ({ view }) => commands.run(HandleBoardPanGestureCommand, {
                phase: BoardPanGesturePhase.Update, pointerId: input.pointerId, point: view,
              }),
              onRelease: () => commands.run(HandleBoardPanGestureCommand, {
                phase: BoardPanGesturePhase.End, pointerId: input.pointerId,
              }),
              cursor: { priority: 110, token: CursorToken.Grabbing },
              onCancel: () => commands.run(HandleBoardPanGestureCommand, {
                phase: BoardPanGesturePhase.Cancel, pointerId: input.pointerId,
              }),
            }),
          };
          this.#pointer.update(pan.point);
          publish();
          break;
        case BoardPanGesturePhase.Update:
          if (pan?.pointerId !== input.pointerId) return;
          commands.run(PanBoardCameraCommand, { x: pan.point.x - input.point.x, y: pan.point.y - input.point.y });
          pan.point = { ...input.point };
          this.#pointer.update(pan.point);
          break;
        case BoardPanGesturePhase.End:
        case BoardPanGesturePhase.Cancel:
          if (pan?.pointerId !== input.pointerId) return;
          pan.release();
          pan = undefined;
          publish();
      }
    });
    return () => {
      pan?.release();
      if (releasePress) releasePress();
      unregister();
      unregisterKeys();
      unregisterPan();
      releaseScroll();
      releaseLabels();
    };
  }
}
