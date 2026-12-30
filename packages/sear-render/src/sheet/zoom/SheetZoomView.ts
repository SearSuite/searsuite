import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { SearCoreSheet } from '@searsuite/sear-assembly-core';
import { LocalActionCommand, SheetCommandBus, type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ZoomPlugin } from '@searsuite/sear-render-scroll';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import {
  PluginKey,
  SessionStateRegistry,
  defineSessionState,
} from '@searsuite/sear-assembly-plugin';
import { ConfigUnit } from '@searsuite/sear-assembly-config';
import { CellProperties } from '@searsuite/sear-render-registry';

import { ReadSheetZoomQuery, SetSheetZoomCommand, SheetZoomObservation } from './SheetZoomCommands';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

const key = new PluginKey('SheetZoom');
/** Stable session-state identity owned by SheetZoomView. */
export const SheetZoomSessionStateDefinition = defineSessionState<number>('sheet.zoom');

export const sheetZoomPluginConfig = {
  minScale: 0.5,
  maxScale: 2,
  step: 0.1,
};

/** Local-only Excel-style sheet view zoom. It never changes document data or OT state. */
@Injectable()
export class SheetZoomView extends ViewExtensionBase<SearCoreSheet, CellProperties> {
  readonly #zoom: ZoomPlugin;

  /** DI token for resolving SheetZoomView. */
  public static readonly symbol = Symbol.for('SheetZoomView');
  /** Stable plugin key for SheetZoomView. */
  public static readonly pluginKey = key;

  #scale = 1;
  readonly #commands: SheetCommandBus;
  #core: SearCoreSheet | undefined;
  readonly #releaseZoom: () => void;
  readonly #releaseShortcuts: () => void;

  constructor(
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
    @Inject(SheetCommandBus.symbol) commands: SheetCommandBus,
    @Inject(ZoomPlugin.symbol) zoom: ZoomPlugin,
  ) {
    super(key);
    this.#zoom = zoom;
    this.#commands = commands;
    this.#releaseZoom = zoom.register({
      key: this.key.key,
      priority: 0,
      limits: () => ({ ...this.#getConfig(), precision: 2 }),
      read: () => this.#scale,
      apply: (scale) => commands.run(SetSheetZoomCommand, scale),
    });
    this.#releaseShortcuts = shortcuts.bind(this.key.key, 0, zoom.shortcuts);
  }

  public destroyView(): void {
    this.#releaseShortcuts();
    this.#releaseZoom();
    this.#core = undefined;
  }

  /** Registers the commands. */
  public registerCommands(commands: SheetCommandBus): void {
    if (this.#commands !== commands) {
      throw new SearError('Sheet zoom commands are already bound to an editor.');
    }
    const zoomPlugin = this;
    commands.register(SetSheetZoomCommand, function createSetSheetZoomCommand(scale) {
      return new LocalActionCommand(SetSheetZoomCommand.id, function applySheetZoomScale(): void {
        const core = zoomPlugin.#core;
        if (core) zoomPlugin.#applyScale(core, scale);
      });
    });
  }

  /** Exposes the current zoom without requiring a session-state capture. */
  public registerQueries(queries: SheetQueryRegistry): void {
    queries.register(ReadSheetZoomQuery, () => this.#scale);
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(SheetZoomObservation, this.#zoom.source(this.key.key));
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    this.registerOwnedSessionState(registry, () =>
      this.#zoom.registerSession(this.key.key, registry, SheetZoomSessionStateDefinition),
    );
  }

  /** @inheritdoc */
  public override registerConfig() {
    return [{ key: this.key, config: new ConfigUnit(sheetZoomPluginConfig) }];
  }
  /** Returns the plugin config. */
  public getConfig(): unknown {
    return this.#getConfig();
  }
  /** Binds command and session behavior independently of scene generation. */
  public initializeView(core: SearCoreSheet): void {
    if (this.#core && this.#core !== core) throw new SearError('Sheet zoom core is already bound to an editor.');
    this.#core = core;
  }

  /** Returns the scale. */
  public getScale(): number {
    return this.#scale;
  }

  #applyScale(core: SearCoreSheet, nextScale: number): void {
    const scale = this.#zoom.normalize(this.key.key, nextScale);
    if (scale === this.#scale) return;

    const scrollManager = core.renderEngine.scrollManager;
    const [oldWidth, oldHeight] = scrollManager.getShape();
    const { x, y } = scrollManager.getState();
    // Keep the logical viewport centre stable while its dimensions change.
    const anchorX = x + oldWidth / 2;
    const anchorY = y + oldHeight / 2;
    const width = (oldWidth * this.#scale) / scale;
    const height = (oldHeight * this.#scale) / scale;

    this.#scale = scale;
    core.renderEngine.setViewScale(scale);
    scrollManager.resize(width, height);
    scrollManager.scrollTo(x === 0 ? 0 : anchorX - width / 2, y === 0 ? 0 : anchorY - height / 2);
    // Scale changes the visible cell range as well as canvas coordinates.
    // Rebuild visual nodes and hit colors before the next pointer event.
    core.refreshViewport();
    this.#zoom.publish(this.key.key);
  }

  #getConfig(): typeof sheetZoomPluginConfig {
    const core = this.#core;
    if (!core) return sheetZoomPluginConfig;
    return (core.configEngine.getConfig<typeof sheetZoomPluginConfig>(this.key) ??
      sheetZoomPluginConfig) as typeof sheetZoomPluginConfig;
  }
}
