import {
  PluginKey, PresentationContributions, PresentationPlugin, runOutsideCommandExecution, type PresentationContribution,
  SessionStateRegistry, SessionStateRestorePhase, type SessionStateDefinition,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';

/** Location that the viewport owner should keep stable when applying a new scale. */
export interface ZoomAnchor {
  /** Horizontal anchor coordinate in view units. */
  readonly x: number;
  /** Vertical anchor coordinate in view units. */
  readonly y: number;
}

/** Bounds, increment and optional rounding policy for a zoom owner. */
export interface ZoomLimits {
  /** Smallest positive scale the owner accepts. */
  readonly minScale: number;
  /** Highest scale the owner accepts. */
  readonly maxScale: number;
  /** Positive change in scale for one keyboard or toolbar increment. */
  readonly step: number;
  /** Fractional digits. An unbounded camera need not round continuous gestures. */
  readonly precision?: number;
}

/** A surface owns its scale, anchor policy and typed zoom command. */
export type ZoomContribution = PresentationContribution & (ZoomLimits | { readonly limits: () => ZoomLimits }) & {
  readonly read: () => number;
  readonly apply: (scale: number, anchor?: ZoomAnchor) => void;
};

type ZoomKey = PresentationContribution['key'];
type ZoomListener = (scale: number) => void;
type ZoomOwner = ZoomContribution & { readonly listeners: Set<ZoomListener> };

/** Normalizes requests and publishes committed scale changes without owning the document or camera. */
@Injectable()
export class ZoomPlugin extends PresentationPlugin {
  /** DI token for the editor-local ZoomPlugin. */
  public static readonly symbol = Symbol.for('ZoomPlugin');
  readonly #owners = new PresentationContributions<ZoomOwner>();
  readonly #platform: Platform;

  /** Use the host platform to report failures from zoom subscribers. */
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(new PluginKey('ZoomPlugin'));
    this.#platform = platform;
  }

  protected onInitialize(): () => void {
    return () => {
      for (const owner of this.#owners.ordered) owner.listeners.clear();
      this.#owners.clear();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#owners.enforceRegistrationBoundary(assertWrite);
  }

  /** Register an owner that supplies scale limits and applies zoom through its own command. */
  public register(owner: ZoomContribution): () => void {
    if (this.disposed) throw new SearError('Zoom plugin has been disposed.');
    this.#limits(owner);
    const listeners = new Set<ZoomListener>();
    const release = this.#owners.register({ ...owner, listeners });
    return () => {
      release();
      listeners.clear();
    };
  }

  /** Used inside a typed command so programmatic, restored and interactive scales share one policy. */
  public normalize(key: ZoomKey, scale: number): number {
    return normalizeZoom(this.#limits(this.#owner(key)), scale);
  }

  /** Dispatch through the active feature's command, optionally keeping a point fixed. */
  public set(scale: number, anchor?: ZoomAnchor): void {
    const owner = this.#owners.ordered[0];
    if (owner) owner.apply(normalizeZoom(this.#limits(owner), scale), anchor);
  }

  /** Move the active owner one increment in the requested direction within its limits. */
  public stepBy(direction: 1 | -1): void {
    const owner = this.#owners.ordered[0];
    if (!owner) return;
    const limits = this.#limits(owner);
    owner.apply(normalizeZoom(limits, owner.read() + direction * limits.step));
  }

  /** Request a scale of one, subject to the active owner's bounds. */
  public reset(): void {
    this.set(1);
  }

  /** The host decides which shortcut scope is eligible for the three shared gestures. */
  public readonly shortcuts = Object.freeze({
    onZoomIn: () => this.stepBy(1),
    onZoomOut: () => this.stepBy(-1),
    onZoomReset: () => this.reset(),
  });

  /** Restore through the same owner as explicit zoom commands, before scroll position restoration. */
  public registerSession(key: ZoomKey, registry: SessionStateRegistry, definition: SessionStateDefinition<number>): void {
    const owner = this.#owner(key);
    registry.register(definition, {
      restorePhase: SessionStateRestorePhase.AfterInitialize,
      capture: owner.read,
      restore: (scale) => {
        SessionStateRegistry.prototype.assertRestorationOpen.call(registry);
        owner.apply(scale);
      },
    });
  }

  /** The owning editor registers this source under its public observation definition. */
  public source(key: ZoomKey) {
    const owner = this.#owner(key);
    return {
      getSnapshot: owner.read,
      subscribe: (listener: ZoomListener) => {
        owner.listeners.add(listener);
        return () => { owner.listeners.delete(listener); };
      },
    };
  }

  /** Publish only after the owner's command has applied the scale and updated its viewport. */
  public publish(key: ZoomKey): void {
    const owner = this.#owner(key);
    const scale = owner.read();
    runOutsideCommandExecution(() => {
      for (const listener of owner.listeners) {
        try {
          listener(scale);
        } catch (error) {
          this.#platform.warn('Zoom listener failed.', error);
        }
      }
    });
  }

  #owner(key: ZoomKey): ZoomOwner {
    const owner = this.#owners.ordered.find((item) => item.key === key);
    if (!owner) throw new SearError('Unregistered zoom owner.', { key });
    return owner;
  }

  #limits(owner: ZoomContribution): ZoomLimits {
    const limits = 'limits' in owner ? owner.limits() : owner;
    const { minScale, maxScale, step, precision } = limits;
    if (![minScale, maxScale, step].every(Number.isFinite) || minScale <= 0 || maxScale < minScale || step <= 0 ||
      (precision !== undefined && (!Number.isInteger(precision) || precision < 0 || precision > 15)))
      throw new SearError('Invalid zoom limits.');
    return limits;
  }
}

function normalizeZoom({ minScale, maxScale, precision }: ZoomLimits, scale: number): number {
  if (!Number.isFinite(scale)) throw new SearError('Zoom requires a finite scale.');
  const factor = precision === undefined ? 1 : 10 ** precision;
  const value = precision === undefined ? scale : Math.round(scale * factor) / factor;
  return Math.min(maxScale, Math.max(minScale, value));
}
