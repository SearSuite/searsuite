import {
  PluginKey, PresentationContributions, PresentationPlugin, type PresentationContribution,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform, RenderFrameScheduler } from '@searsuite/sear-foundation-platform';

/** Owners keep their scene, damage and projection policies. The plugin only schedules their paints. */
export interface RenderContribution extends PresentationContribution {
  /** Paint this owner's pending scene changes when its frame is due. */
  readonly render: () => void;
}

/** Per-owner control of deferred and synchronous rendering on the shared frame scheduler. */
export interface RenderInvalidation {
  /** Whether this owner has a paint request awaiting a frame. */
  readonly pending: boolean;
  /** Coalesce repeated requests until the next frame. */
  request(): void;
  /** Paint only this owner if it has outstanding work. */
  flush(): boolean;
  /** Paint synchronously, consuming pending work for this owner. */
  renderNow(): void;
  /** Remove this owner's outstanding request while keeping the registration live. */
  cancel(): void;
  /** Unregister this owner and discard its outstanding paint request. */
  dispose(): void;
}

interface RenderJob extends RenderContribution {
  readonly state: { active: boolean; frame: number };
}

/** One animation frame per presentation, with independent synchronous flush and cancellation. */
@Injectable()
export class RenderInvalidationPlugin extends PresentationPlugin {
  /** DI token for the editor-local RenderInvalidationPlugin. */
  public static readonly symbol = Symbol.for('RenderInvalidationPlugin');
  readonly #platform: Platform;
  readonly #scheduler: RenderFrameScheduler;
  readonly #jobs = new PresentationContributions<RenderJob>(() => this.#syncJobs());
  #active: readonly RenderJob[] = [];
  #frame = 1;
  #pending = 0;

  /** Create a shared frame scheduler on the editor's host platform. */
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(new PluginKey('RenderInvalidationPlugin'));
    this.#platform = platform;
    this.#scheduler = new RenderFrameScheduler(platform, () => this.#paint());
  }

  protected onInitialize(): () => void {
    return () => {
      this.#jobs.clear();
      this.#syncJobs();
      this.#scheduler.destroy();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#jobs.enforceRegistrationBoundary(assertWrite);
  }

  /** Register a renderer and return its independent frame controls. */
  public register(owner: RenderContribution): RenderInvalidation {
    if (this.disposed) throw new SearError('Render invalidation plugin has been disposed.');
    const state = { active: false, frame: 0 };
    const dispose = this.#jobs.register({ ...owner, state });
    const render = owner.render;
    const cancel = () => this.#cancel(state);
    const renderNow = () => {
      if (!state.active) return;
      cancel();
      render();
    };
    return Object.freeze({
      get pending() { return state.frame !== 0; },
      request: () => {
        if (!state.active || state.frame) return;
        state.frame = this.#frame;
        this.#pending++;
        this.#scheduler.request();
      },
      cancel,
      flush: () => {
        if (!state.frame) return false;
        renderNow();
        return true;
      },
      renderNow,
      dispose,
    });
  }

  #cancel(state: RenderJob['state']): void {
    if (!state.frame) return;
    state.frame = 0;
    if (--this.#pending === 0) this.#scheduler.cancel();
  }

  #syncJobs(): void {
    const jobs = this.#jobs.ordered;
    for (const previous of this.#active) {
      if (jobs.includes(previous)) continue;
      previous.state.active = false;
      this.#cancel(previous.state);
    }
    this.#active = jobs;
    for (const job of jobs) job.state.active = true;
  }

  #paint(): void {
    // Invalidation during a paint belongs to the next frame, even for a later owner in this list.
    const frame = this.#frame++;
    for (const job of this.#active) {
      if (job.state.frame !== frame) continue;
      job.state.frame = 0;
      this.#pending--;
      try {
        job.render();
      } catch (error) {
        this.#platform.warn('Editor render frame failed.', error);
      }
    }
  }
}
