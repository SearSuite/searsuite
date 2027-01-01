import { ScrollPlugin, scrollUnitSize } from '@searsuite/sear-render-scroll';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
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
import type { RenderViewportSize } from '@searsuite/sear-render-context';
import { BaseView, type BaseViewSetupContext } from '../../BaseView';
import { PaintBaseCommand } from '../viewport/BaseViewport';
import { BaseBookConnection } from '../../BaseBookConnection';
import { BaseBookNavigationView } from './BaseBookNavigationView';
import { BaseBookViewCommandBus } from '../../BaseBookViewCommandBus';
import {
  ClickBaseNavigationCommand,
  PressBaseNavigationCommand,
  HoverBaseNavigationCommand,
  ReadBaseViewportQuery,
  RenderBaseCommand,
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
export class BaseBookNavigationController extends BaseView {
  public static readonly symbol = Symbol.for('BaseBookNavigationController');
  readonly #book: BaseBookConnection;
  readonly #commands: BaseBookViewCommandBus;
  readonly #queries: QueryRegistry;
  #preferredWidth = 0;
  #pressed: { readonly tableId: string; readonly viewId?: string } | undefined;
  #release?: () => void;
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
    this.#view = view;
    this.#cursor = cursor;
    this.#pointer = pointer;
    this.#scroll = scroll;
    this.#shortcuts = shortcuts;
  }

  public configure({ runtime }: BaseViewSetupContext): void {
    if (!Number.isFinite(runtime.navigationWidth) || runtime.navigationWidth <= 0)
      throw new SearError('Invalid BaseBook viewport.', { preferredWidth: runtime.navigationWidth });
    this.#preferredWidth = runtime.navigationWidth;
    this.updateViewport(runtime.initialViewport, true);
  }

  public updateViewport(size: RenderViewportSize, resized: boolean): void {
    const previous = this.#layout;
    if (!previous || !resized)
      this.#layout = layoutNavigation(this.#book.queries.run(ReadBaseNavigationQuery, undefined));
    const reveal = resized || previous?.tableId !== this.#layout.tableId || previous?.viewId !== this.#layout.viewId ||
      previous?.selected !== this.#layout.selected;
    this.#viewport = Object.freeze({
      ...size,
      navigationWidth: Math.min(size.width, this.#preferredWidth),
      scrollTop: navigationOffset(this.#layout, size.height, this.#viewport?.scrollTop ?? 0, reveal),
    });
    this.#pointer.refresh();
  }

  public registerQueries(): void {
    this.#queries.register(ReadBaseViewportQuery, () => this.#viewport);
  }

  public registerCommands(): void {
    const { commands } = this.#book;
    const local = this.#commands;
    local.register(ScrollBaseNavigationCommand, (delta) => {
      if (!Number.isFinite(delta)) throw new SearError('Invalid navigation scroll.', { delta });
      const { height, scrollTop } = this.#viewport;
      const next = navigationOffset(this.#layout, height, scrollTop + delta, false);
      if (next === scrollTop) return false;
      this.#viewport = Object.freeze({ ...this.#viewport, scrollTop: next });
      this.#pointer.refresh();
      local.run(PaintBaseCommand, undefined);
      return true;
    });
    local.register(HoverBaseNavigationCommand, (point) => {
      const previous = this.#hoveredRow();
      if (point.x < 0 || point.y < 0) this.#pointer.leave();
      else this.#pointer.update(point);
      if (this.#hoveredRow() !== previous) local.run(PaintBaseCommand, undefined);
    });
    local.register(PressBaseNavigationCommand, (point) => {
      this.#pressed = point ? this.#layout.rows[this.#hit(point)] : undefined;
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
  }

  public initialize(): void {
    const { commands, observations } = this.#book;
    const local = this.#commands;
    const unregisterCursor = registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key,
      priority: 10,
      token: CursorToken.Pointer,
      hit: (point) => {
        const row = this.#hit(point);
        return row >= 0 ? row : undefined;
      },
    });
    const unregisterClick = this.#pointer.registerInput({
      key: this.key.key, kind: ['down', 'leave', 'click'], priority: 10,
      handle: ({ kind, position, button, clickCount }) => {
        const pressed = this.#pressed;
        local.run(PressBaseNavigationCommand, kind === 'down' && !button ? position : null);
        // A click can relayout the list under the pointer. Never retarget a release or repeated click.
        if (button || kind !== 'click' || !pressed || (clickCount ?? 1) > 1) return false;
        const released = this.#layout.rows[this.#hit(position)];
        if (!released || released.tableId !== pressed.tableId || released.viewId !== pressed.viewId) return false;
        local.run(ClickBaseNavigationCommand, position);
        return true;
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
    this.#release = () => {
      unsubscribe();
      unregisterClick();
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

  public destroyView(): void {
    this.#release?.();
  }

  public renderLayer() {
    const frame = navigationFrame(this.#layout, this.#viewport, this.#hoveredRow());
    return {
      clip: { x: 0, y: 0, width: frame.width, height: frame.height },
      nodes: this.#view.render(frame),
    };
  }
}
