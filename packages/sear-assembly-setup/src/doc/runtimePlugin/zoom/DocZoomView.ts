import { type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  Pipeline,
  PluginKey,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { ZoomPlugin } from '@searsuite/sear-render-scroll';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { DocView, type DocKeyboardHandlerRegistrationContext, type DocViewSetupContext } from '../../DocViewContracts';
import { DocLayoutProjectionKey } from '../../DocViewKeys';
import { EditorShortcutScope } from '@searsuite/sear-render-input';
import { DocViewportEnvironment } from '../../DocViewportEnvironment';
import {
  DocZoomObservation,
  DocZoomSessionStateDefinition,
  ReadDocZoomQuery,
  SetDocZoomCommand,
  docZoomConfig,
} from './DocZoomCommands';

/** Optional presentation extension for local document display zoom. */
@Injectable()
export class DocZoomView extends DocView {
  /** Editor-local DI identity. */
  public static readonly symbol = Symbol.for('DocZoomView');
  readonly #viewport: DocViewportEnvironment;
  readonly #zoom: ZoomPlugin;
  #drag: DocViewSetupContext['runtime']['input']['drag'] | undefined;
  #releaseZoom: (() => void) | undefined;

  public constructor(
    @Inject(DocViewportEnvironment.symbol) viewport: DocViewportEnvironment,
    @Inject(ZoomPlugin.symbol) zoom: ZoomPlugin,
  ) {
    super(new PluginKey('DocZoomView'));
    this.#viewport = viewport;
    this.#zoom = zoom;
  }

  public configure({ runtime }: DocViewSetupContext): void {
    this.#drag = runtime.input.drag;
    this.#releaseZoom = this.#zoom.register({
      key: this.key.key,
      priority: 0,
      ...docZoomConfig,
      precision: 2,
      read: () => this.#viewport.getViewScale(),
      apply: (scale) => runtime.commands.run(SetDocZoomCommand, scale),
    });
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocZoomCommand, (nextScale) => {
      const scale = this.#zoom.normalize(this.key.key, nextScale);
      return {
        id: SetDocZoomCommand.id,
        execute: () => {
          const pipeline = new Pipeline(SetDocZoomCommand.id);
          if (scale === this.#viewport.getViewScale()) return { pipeline };
          pipeline.addLocalAction(SetDocZoomCommand.id, () => {
            // Active drag previews use the previous coordinate transform, including child surfaces.
            this.#drag?.cancel();
            this.#viewport.applyViewScale(scale);
            this.#zoom.publish(this.key.key);
          });
          pipeline.invalidate(`${SetDocZoomCommand.id}:render`, DocLayoutProjectionKey);
          return { pipeline };
        },
      };
    });
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocZoomQuery, () => this.#viewport.getViewScale());
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocZoomObservation, this.#zoom.source(this.key.key));
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    this.registerOwnedSessionState(registry, () =>
      this.#zoom.registerSession(this.key.key, registry, DocZoomSessionStateDefinition),
    );
  }

  public registerKeyboardHandlers({ bindings }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers(this.#zoom.shortcuts, { scope: EditorShortcutScope, priority: 300 });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#drag = undefined;
    this.#releaseZoom?.();
    this.#releaseZoom = undefined;
  }
}
