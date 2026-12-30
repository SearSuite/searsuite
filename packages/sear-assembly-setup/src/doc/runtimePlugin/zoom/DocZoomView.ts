import { type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  Pipeline,
  PluginKey,
  SessionStateRestorePhase,
  type SessionStateRegistry,
  runOutsideCommandExecution,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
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
  readonly #listeners = new Set<(scale: number) => void>();
  #runtime: DocViewSetupContext['runtime'] | null = null;

  /** Binds zoom to this visual editor's viewport owner. */
  public constructor(@Inject(DocViewportEnvironment.symbol) viewport: DocViewportEnvironment) {
    super(new PluginKey('DocZoomView'));
    this.#viewport = viewport;
  }

  public configure({ runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocZoomCommand, (nextScale) => {
      if (!Number.isFinite(nextScale)) throw new SearError('Document zoom must be a finite number.');
      const scale =
        Math.round(Math.min(docZoomConfig.maxScale, Math.max(docZoomConfig.minScale, nextScale)) * 100) / 100;
      return {
        id: SetDocZoomCommand.id,
        execute: () => {
          const pipeline = new Pipeline(SetDocZoomCommand.id);
          if (scale === this.#viewport.getViewScale()) return { pipeline };
          pipeline.addLocalAction(SetDocZoomCommand.id, () => {
            this.#viewport.applyViewScale(scale);
            runOutsideCommandExecution(() => {
              for (const listener of this.#listeners) {
                try {
                  listener(scale);
                } catch (error) {
                  this.#runtime?.platform.warn('Document zoom listener failed.', error);
                }
              }
            });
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
    observations.register(DocZoomObservation, {
      getSnapshot: () => this.#viewport.getViewScale(),
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => {
          this.#listeners.delete(listener);
        };
      },
    });
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    this.registerOwnedSessionState(registry, () => {
      registry.register(DocZoomSessionStateDefinition, {
        restorePhase: SessionStateRestorePhase.AfterInitialize,
        capture: () => this.#viewport.getViewScale(),
        restore: (scale) => {
          registry.assertRestorationOpen();
          this.#runtime?.commands.run(SetDocZoomCommand, scale);
        },
      });
    });
  }

  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    const change = (step: number) => void commands.run(SetDocZoomCommand, this.#viewport.getViewScale() + step);
    bindings.registerKeyboardHandlers(
      {
        onZoomIn: () => change(docZoomConfig.step),
        onZoomOut: () => change(-docZoomConfig.step),
        onZoomReset: () => void commands.run(SetDocZoomCommand, 1),
      },
      { scope: EditorShortcutScope, priority: 300 },
    );
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#listeners.clear();
    this.#runtime = null;
  }
}
