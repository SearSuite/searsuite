import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  BaseNavigationObservation,
  ReadBaseNavigationQuery,
  SelectBaseTableCommand,
  SelectBaseViewCommand,
  ToggleBaseTableCommand,
} from '@searsuite/sear-assembly-base';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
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
  layoutNavigation,
  navigationFrame,
  navigationHit,
  navigationOffset,
} from './BaseBookNavigationLayout';

/** Owns one mount's geometry and input. Only semantic selection commands cross into the book. */
@Injectable()
export class BaseBookNavigationController {
  public static readonly symbol = Symbol.for('BaseBookNavigationController');
  readonly #book: BaseBookConnection;
  readonly #commands: BaseBookViewCommandBus;
  readonly #queries: QueryRegistry;
  readonly #renderer: ViewportRenderEngine;
  readonly #view: BaseBookNavigationView;
  #layout!: ReturnType<typeof layoutNavigation>;
  #viewport!: BaseBookViewport;
  #hover = -1;

  public constructor(
    @Inject(BaseBookConnection.symbol) book: BaseBookConnection,
    @Inject(BaseBookViewCommandBus.symbol) commands: BaseBookViewCommandBus,
    @Inject(QueryRegistry.symbol) queries: QueryRegistry,
    @Inject(ViewportRenderEngine.symbol) renderer: ViewportRenderEngine,
    @Inject(BaseBookNavigationView.symbol) view: BaseBookNavigationView,
  ) {
    this.#book = book;
    this.#commands = commands;
    this.#queries = queries;
    this.#renderer = renderer;
    this.#view = view;
  }

  public register(preferredWidth: number): () => void {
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
      this.#hover = -1;
      this.#render();
      return true;
    });
    local.register(HoverBaseNavigationCommand, ({ x, y }) => {
      const hover = navigationHit(this.#viewport, this.#layout.rows.length, x, y);
      if (hover === this.#hover) return;
      this.#hover = hover;
      this.#render();
    });
    local.register(ClickBaseNavigationCommand, ({ x, y }) => {
      const row = this.#layout.rows[navigationHit(this.#viewport, this.#layout.rows.length, x, y)];
      if (!row) return;
      const { tableId, viewId } = row;
      if (viewId !== undefined) commands.run(SelectBaseViewCommand, { tableId, viewId });
      else commands.run(tableId === this.#layout.tableId ? ToggleBaseTableCommand : SelectBaseTableCommand, { tableId });
    });
    // The first resize reads the latest snapshot and surfaces any initial render failure to the caller.
    return observations.subscribe(BaseNavigationObservation, () => {
      if (this.#viewport) local.run(RenderBaseCommand, undefined);
    });
  }

  #refresh(reveal: boolean): void {
    const { height, scrollTop } = this.#viewport;
    this.#viewport = { ...this.#viewport, scrollTop: navigationOffset(this.#layout, height, scrollTop, reveal) };
    this.#hover = -1;
    this.#render();
  }

  #render(): void {
    const frame = navigationFrame(this.#layout, this.#viewport, this.#hover);
    this.#renderer.render(
      'base.navigation',
      { x: 0, y: 0, width: frame.width, height: frame.height },
      this.#view.render(frame),
    );
  }
}
