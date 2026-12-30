import { ScrollPlugin, scrollUnitSize } from '@searsuite/sear-render-scroll';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import {
  BaseNavigationObservation,
  ReadBaseNavigationQuery,
  SelectBaseTableCommand,
  SelectBaseViewCommand,
  ToggleBaseTableCommand,
} from '@searsuite/sear-assembly-base';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { CursorPlugin, CursorToken, PointerPlugin, registerPointerTarget, type PointerPosition } from '@searsuite/sear-render-cursor';
import { ViewportRenderEngine } from '@searsuite/sear-render-engine';
import { BaseBookConnection } from '../../BaseBookConnection';
import { BaseBookNavigationView } from './BaseBookNavigationView';
import { BaseBookViewCommandBus } from '../../BaseBookViewCommandBus';
import {
  ClickBaseNavigationCommand,
  HoverBaseNavigationCommand,
  ReadBaseViewportQuery,
  RenderBaseCommand,
  ResizeBaseViewportCommand,
  ScrollBaseNavigationCommand,
  type BaseBookViewport,
} from '../../BaseBookViewCommands';
import {
  line,
  layoutNavigation,
  navigationFrame,
  navigationHit,
  navigationOffset,
} from './BaseBookNavigationLayout';

/** Owns one mount's geometry and input. Only semantic selection commands cross into the book. */
@Injectable()
export class BaseBookNavigationController extends PresentationPlugin<number> {
  public static readonly symbol = Symbol.for('BaseBookNavigationController');
  readonly #book: BaseBookConnection;
  readonly #commands: BaseBookViewCommandBus;
  readonly #queries: QueryRegistry;
  readonly #renderer: ViewportRenderEngine;
  readonly #view: BaseBookNavigationView;
  readonly #cursor: CursorPlugin;
  readonly #pointer: PointerPlugin;
  readonly #scroll: ScrollPlugin;
  readonly #shortcuts: ShortcutPlugin;
  #layout!: ReturnType<typeof layoutNavigation>;
  #viewport!: BaseBookViewport;

  public constructor(
    @Inject(BaseBookConnection.symbol) book: BaseBookConnection,
    @Inject(BaseBookViewCommandBus.symbol) commands: BaseBookViewCommandBus,
    @Inject(QueryRegistry.symbol) queries: QueryRegistry,
    @Inject(ViewportRenderEngine.symbol) renderer: ViewportRenderEngine,
    @Inject(BaseBookNavigationView.symbol) view: BaseBookNavigationView,
    @Inject(CursorPlugin.symbol) cursor: CursorPlugin,
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin,
    @Inject(ScrollPlugin.symbol) scroll: ScrollPlugin,
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
  ) {
    super(new PluginKey('BaseBookNavigationController'));
    this.#book = book;
    this.#commands = commands;
    this.#queries = queries;
    this.#renderer = renderer;
    this.#view = view;
    this.#cursor = cursor;
    this.#pointer = pointer;
    this.#scroll = scroll;
    this.#shortcuts = shortcuts;
  }

  protected onInitialize(preferredWidth: number): () => void {
    const { commands, queries, observations } = this.#book;
    const local = this.#commands;
    const read = () => layoutNavigation(queries.run(ReadBaseNavigationQuery, undefined));
    this.#queries.register(ReadBaseViewportQuery, () => this.#viewport);
    local.register(ResizeBaseViewportCommand, (size) => {
      if (
        !size ||
        ![size.width, size.height, size.rasterScale, preferredWidth].every((v) => Number.isFinite(v) && v > 0)
      )
        throw new SearError('Invalid BaseBook viewport.', { size, preferredWidth });
      const layout = this.#layout ?? read();
      this.#renderer.resize(size);
      this.#layout = layout;
      this.#viewport = {
        ...size,
        navigationWidth: Math.min(size.width, preferredWidth),
        scrollTop: this.#viewport?.scrollTop ?? 0,
      };
      this.#refresh(true);
    });
    local.register(RenderBaseCommand, () => {
      const previous = this.#layout;
      this.#layout = read();
      this.#refresh(previous.tableId !== this.#layout.tableId || previous.viewId !== this.#layout.viewId);
    });
    local.register(ScrollBaseNavigationCommand, (delta) => {
      if (!Number.isFinite(delta)) throw new SearError('Invalid navigation scroll.', { delta });
      const { height, scrollTop } = this.#viewport;
      const next = navigationOffset(this.#layout, height, scrollTop + delta, false);
      if (next === scrollTop) return false;
      this.#viewport = { ...this.#viewport, scrollTop: next };
      this.#pointer.refresh();
      this.#render();
      return true;
    });
    local.register(HoverBaseNavigationCommand, (point) => {
      const previous = this.#hoveredRow();
      if (point.x < 0 || point.y < 0) this.#pointer.leave();
      else this.#pointer.update(point);
      if (this.#hoveredRow() !== previous) this.#render();
    });
    local.register(ClickBaseNavigationCommand, (point) => {
      const target = this.#pointer.hit(point);
      if (target?.key !== this.key.key || typeof target.value !== 'number') return;
      const row = this.#layout.rows[target.value];
      if (!row) return;
      const { tableId, viewId } = row;
      if (viewId !== undefined) commands.run(SelectBaseViewCommand, { tableId, viewId });
      else commands.run(tableId === this.#layout.tableId ? ToggleBaseTableCommand : SelectBaseTableCommand, { tableId });
    });
    const unregisterCursor = registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key,
      priority: 10,
      token: CursorToken.Pointer,
      hit: (point) => {
        const row = this.#hit(point);
        return row >= 0 ? row : undefined;
      },
    });
    const unregisterScroll = this.#scroll.register({
      key: this.key.key,
      priority: 10,
      contains: ({ x, y }) => x >= 0 && y >= 0 && x < this.#viewport.navigationWidth && y < this.#viewport.height,
      onScroll: ({ ctrlKey, unit, deltaY }) => {
        if (ctrlKey) return false;
        return local.run(ScrollBaseNavigationCommand, deltaY * scrollUnitSize(unit, line, this.#viewport.height)).result;
      },
    });
    const unregisterShortcuts = this.#shortcuts.register({
      key: this.key.key,
      priority: 10,
      handle: ({ key, altKey, ctrlKey, metaKey, shiftKey }) => {
        if (!this.#viewport || altKey || ctrlKey || metaKey || shiftKey) return false;
        if (key === 'PageUp' || key === 'PageDown')
          return local.run(ScrollBaseNavigationCommand, key === 'PageUp' ? -this.#viewport.height : this.#viewport.height).result;
        if (key !== 'ArrowDown' && key !== 'ArrowUp') return false;
        const step = key === 'ArrowDown' ? 1 : -1;
        const { rows, selected } = this.#layout;
        for (let index = selected + step; index >= 0 && index < rows.length; index += step) {
          const row = rows[index];
          if (row.viewId !== undefined) {
            commands.run(SelectBaseViewCommand, { tableId: row.tableId, viewId: row.viewId });
            return true;
          }
          if (!row.expanded) {
            commands.run(SelectBaseTableCommand, { tableId: row.tableId });
            return true;
          }
        }
        return false;
      },
    });
    const unsubscribe = observations.subscribe(BaseNavigationObservation, () => {
      if (this.#viewport) local.run(RenderBaseCommand, undefined);
    });
    return () => {
      unsubscribe();
      unregisterShortcuts();
      unregisterScroll();
      unregisterCursor();
    };
  }

  #hoveredRow(): number {
    const hit = this.#pointer.current;
    return hit?.key === this.key.key && typeof hit.value === 'number' ? hit.value : -1;
  }

  #hit(point: PointerPosition | undefined): number {
    return point && this.#viewport ? navigationHit(this.#viewport, this.#layout.rows.length, point.x, point.y) : -1;
  }

  #refresh(reveal: boolean): void {
    const { height, scrollTop } = this.#viewport;
    this.#viewport = { ...this.#viewport, scrollTop: navigationOffset(this.#layout, height, scrollTop, reveal) };
    this.#pointer.refresh();
    this.#render();
  }

  #render(): void {
    const frame = navigationFrame(this.#layout, this.#viewport, this.#hoveredRow());
    this.#renderer.render(
      'base.navigation',
      { x: 0, y: 0, width: frame.width, height: frame.height },
      this.#view.render(frame),
    );
  }
}
