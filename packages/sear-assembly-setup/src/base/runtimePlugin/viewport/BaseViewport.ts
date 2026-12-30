import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { RenderContext, snapshotRenderViewport, type RenderViewportSize } from '@searsuite/sear-render-context';
import { ViewportRenderEngine, type ViewportLayer } from '@searsuite/sear-render-engine';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type NodeProperties } from '@searsuite/sear-render-node';
import { RenderInvalidationPlugin, ViewportPlugin } from '@searsuite/sear-render-scroll';
import { BaseBookViewCommandBus } from '../../BaseBookViewCommandBus';
import {
  BaseViewportObservation, ReadBaseViewportQuery, ResizeBaseViewportCommand, RenderBaseCommand, type BaseBookViewport,
} from '../../BaseBookViewCommands';
import type { BaseView } from '../../BaseView';

export const PaintBaseCommand = defineCommand<'baseBookView', void, void>('base.viewport.paint');
type Views = ViewExtensionRegistry<BaseBookViewport, NodeProperties, BaseView>;

/** Owns one surface. Layers never clear or resize each other's frames. */
@Injectable()
export class BaseViewport extends PresentationPlugin {
  public static readonly symbol = Symbol.for('BaseViewport');
  readonly #commands: BaseBookViewCommandBus;
  readonly #queries: QueryRegistry;
  readonly #observations: ObservationRegistry;
  readonly #context: RenderContext;
  readonly #renderer: ViewportRenderEngine;
  readonly #views: Views;
  readonly #viewport: ViewportPlugin;
  readonly #invalidation: RenderInvalidationPlugin;

  public constructor(
    @Inject(BaseBookViewCommandBus.symbol) commands: BaseBookViewCommandBus,
    @Inject(QueryRegistry.symbol) queries: QueryRegistry,
    @Inject(ObservationRegistry.symbol) observations: ObservationRegistry,
    @Inject(RenderContext.symbol) context: RenderContext,
    @Inject(ViewportRenderEngine.symbol) renderer: ViewportRenderEngine,
    @Inject(ViewExtensionRegistry.symbol) views: Views,
    @Inject(ViewportPlugin.symbol) viewport: ViewportPlugin,
    @Inject(RenderInvalidationPlugin.symbol) invalidation: RenderInvalidationPlugin,
  ) {
    super(new PluginKey('BaseViewport'));
    this.#commands = commands;
    this.#queries = queries;
    this.#observations = observations;
    this.#context = context;
    this.#renderer = renderer;
    this.#views = views;
    this.#viewport = viewport;
    this.#invalidation = invalidation;
  }

  protected onInitialize(): () => void {
    const lifecycle = new EditorLifecycleStack();
    const key = this.key.key;
    const read = () => this.#queries.run(ReadBaseViewportQuery, undefined);
    const listeners = new Set<(value: BaseBookViewport) => void>();
    let previous: BaseBookViewport | undefined;
    let bounds: RenderViewportSize | undefined;
    const job = this.#invalidation.register({
      key, priority: 0,
      render: () => {
        const viewport = read();
        const layers: ViewportLayer[] = [];
        this.#views.forEach((view) => {
          const layer = view.renderLayer?.(viewport);
          if (layer) layers.push({ ...layer, key: view.key.key });
        });
        this.#renderer.render(viewport, layers);
        if (previous && previous.width === viewport.width && previous.height === viewport.height &&
          previous.rasterScale === viewport.rasterScale && previous.scrollTop === viewport.scrollTop &&
          previous.navigationWidth === viewport.navigationWidth) return;
        previous = viewport;
        for (const listener of listeners) listener(viewport);
      },
    });
    lifecycle.add(() => job.dispose());
    lifecycle.add(this.#commands.register(PaintBaseCommand, () => job.renderNow()));
    lifecycle.add(this.#commands.register(ResizeBaseViewportCommand, (size) => {
      const next = snapshotRenderViewport(size, 'BaseBook');
      bounds = next;
      this.#renderer.resize(next);
      this.#views.forEach((view) => view.updateViewport?.(next, true));
      job.renderNow();
    }));
    lifecycle.add(this.#commands.register(RenderBaseCommand, () => {
      const current = bounds;
      if (!current) return;
      this.#views.forEach((view) => view.updateViewport?.(current, false));
      job.renderNow();
    }));
    lifecycle.add(this.#observations.register(BaseViewportObservation, {
      getSnapshot: read,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }));
    lifecycle.add(this.#viewport.register({
      key, priority: 0, current: () => bounds ?? { width: 0, height: 0 },
      resize: (size) => this.#commands.run(ResizeBaseViewportCommand, { ...size, rasterScale: this.#context.getRasterScale() }),
    }));
    return () => lifecycle.dispose();
  }
}
