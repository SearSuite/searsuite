import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, PluginKey, PresentationContributions, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';

/** Logical position on one presentation. The host may attach world or scene information. */
export interface PointerPosition {
  /** Horizontal coordinate in local view units. */
  readonly x: number;
  /** Vertical coordinate in local view units. */
  readonly y: number;
}

/** A feature owns its geometry. Only undefined indicates a miss. */
export interface PointerTarget<P extends PointerPosition = PointerPosition, T = unknown> {
  /** Stable identity used by input bindings and cursor rules. */
  readonly key: string | symbol;
  /** Higher priorities are tested first when target geometry overlaps. */
  readonly priority: number;
  /** Return a semantic value at this position or undefined to continue testing. */
  readonly hit: (position: P) => T | undefined;
}

/** The winning semantic target, independent of cursor decoration or capture. */
export interface PointerHit {
  /** Identity of the target that won the hit test. */
  readonly key: string | symbol;
  /** Semantic value returned by that target. */
  readonly value: unknown;
}

/** Normalized logical input. Routing never gives features a native event or a live render node. */
export interface PointerInput<P extends PointerPosition = PointerPosition> {
  /** Phase of the original interaction, independent of hover refreshes. */
  readonly kind: 'down' | 'move' | 'up' | 'click' | 'dblclick' | 'leave';
  /** Immutable pointer location relative to the presentation surface. */
  readonly position: Readonly<P>;
  /** Host pointer identifier when individual devices can be tracked. */
  readonly pointerId?: number | undefined;
  /** Consecutive activations reported for this press. */
  readonly clickCount?: number | undefined;
  /** Button that caused the event, with zero indicating the primary button. */
  readonly button?: number | undefined;
  /** Bit mask of all buttons held when the event was sampled. */
  readonly buttons?: number | undefined;
  /** Whether Shift was held during this input. */
  readonly shiftKey?: boolean | undefined;
  /** Whether Alt or Option was held during this input. */
  readonly altKey?: boolean | undefined;
  /** Whether Control was held during this input. */
  readonly ctrlKey?: boolean | undefined;
  /** Whether the platform Meta key was held during this input. */
  readonly metaKey?: boolean | undefined;
}

/** Registers one feature's input handler for selected pointer phases. */
export interface PointerBinding<P extends PointerPosition = PointerPosition> {
  /** Stable key for replacing or releasing the input binding. */
  readonly key: string | symbol;
  /** Higher-priority bindings receive a matching input first. */
  readonly priority: number;
  /** One phase or a list of phases to receive. */
  readonly kind: PointerInput['kind'] | readonly PointerInput['kind'][];
  /** Optionally restrict this binding to the winning target. */
  readonly target?: string | symbol;
  /** Return true to consume the event and stop lower-priority bindings. */
  readonly handle: (input: PointerInput<P>, hit: PointerHit | undefined) => boolean | void;
}

function acceptsInput(binding: PointerBinding['kind'], kind: PointerInput['kind']): boolean {
  return typeof binding === 'string' ? binding === kind : binding.includes(kind);
}

const RefreshPointerCommand = defineCommand<'presentation', void, void>('presentation.pointer.refresh');

type Listener<P> = (position: Readonly<P> | undefined, hit: PointerHit | undefined) => void;

/** One logical pointer per presentation, shared by hover, interaction and cursor contributions. */
@Injectable()
export class PointerPlugin<P extends PointerPosition = PointerPosition> extends PresentationPlugin {
  /** DI token for the editor-local PointerPlugin. */
  public static readonly symbol = Symbol.for('PointerPlugin');
  readonly #commands: PresentationCommandBus;
  readonly #platform: Platform;
  readonly #update = defineCommand<'presentation', P | undefined, void>('presentation.pointer.update');
  readonly #inputs = new PresentationContributions<PointerBinding<P>>();
  readonly #targets = new PresentationContributions<PointerTarget<P>>(() => {
    if (this.#position) this.refresh();
  });
  readonly #listeners = new Set<Listener<P>>();
  #position: Readonly<P> | undefined;
  #current: PointerHit | undefined;

  /** Bind pointer publication and listener diagnostics to one presentation. */
  public constructor(
    @Inject(PresentationCommandBus.symbol) commands: PresentationCommandBus,
    @Inject(Platform.symbol) platform: Platform,
  ) {
    super(new PluginKey('PointerPlugin'));
    this.#commands = commands;
    this.#platform = platform;
  }

  protected onInitialize(): () => void {
    const lifecycle = new EditorLifecycleStack();
    lifecycle.add(this.#commands.register(this.#update, (position) => {
      const sample = position && Number.isFinite(position.x) && Number.isFinite(position.y)
        ? Object.freeze({ ...position }) : undefined;
      this.#publish(sample);
    }));
    lifecycle.add(this.#commands.register(RefreshPointerCommand, () => this.#publish(this.#position)));
    return () => {
      lifecycle.dispose();
      this.#position = undefined;
      this.#current = undefined;
      this.#listeners.clear();
      this.#inputs.clear();
      this.#targets.clear();
    };
  }

  /** Most recent hover sample, or undefined after the pointer leaves. */
  public get position(): Readonly<P> | undefined {
    return this.#position;
  }

  /** Cached semantic hit for the current sample. */
  public get current(): PointerHit | undefined {
    return this.#current;
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#targets.enforceRegistrationBoundary(assertWrite);
    this.#inputs.enforceRegistrationBoundary(assertWrite);
  }

  /** Register a phase-specific handler and return its independent cleanup. */
  public registerInput(binding: PointerBinding<P>): () => void {
    if (this.disposed || typeof binding.handle !== 'function') throw new SearError('Invalid pointer binding.');
    return this.#inputs.register(binding);
  }

  /** Whether any active binding accepts this phase. */
  public handles(kind: PointerInput['kind']): boolean {
    return this.#inputs.ordered.some((binding) => acceptsInput(binding.kind, kind));
  }

  /** The first consumer wins. A hover refresh never replays an input. */
  public dispatchInput(input: PointerInput<P>): boolean {
    if (this.disposed || !this.handles(input.kind) ||
      !Number.isFinite(input.position.x) || !Number.isFinite(input.position.y)) return false;
    const sample = Object.freeze({ ...input, position: Object.freeze({ ...input.position }) });
    return this.#commands.runWithoutMutationAuthority(() => {
      const hit = input.kind === 'leave' ? undefined
        : input.position === this.#position ? this.#current : this.hit(sample.position);
      for (const binding of this.#inputs.ordered) {
        if (!acceptsInput(binding.kind, sample.kind) || (binding.target !== undefined && binding.target !== hit?.key)) continue;
        if (binding.handle(sample, hit)) return true;
      }
      return false;
    });
  }

  /** Add a hit-test contribution and refresh the current hover sample. */
  public register(target: PointerTarget<P>): () => void {
    if (this.disposed) throw new SearError('Pointer plugin has been disposed.');
    if (typeof target.hit !== 'function') throw new SearError('A target requires a hit test.');
    return this.#targets.register(target);
  }

  /** Query geometry without moving the pointer or replaying any input handlers. */
  public hit(position: P): PointerHit | undefined {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return undefined;
    for (const target of this.#targets.ordered) {
      const value = target.hit(position);
      if (value !== undefined) return Object.freeze({ key: target.key, value });
    }
    return undefined;
  }

  /** Observe changes to the pointer position or its semantic target. */
  public subscribe(listener: Listener<P>): () => void {
    if (this.disposed) throw new SearError('Pointer plugin has been disposed.');
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Publish a local position and resolve the winning target once. */
  public update(position: P): void {
    if (!this.disposed) this.#commands.run(this.#update, position);
  }

  /** Clear the hover sample and notify subscribers when the pointer leaves. */
  public leave(): void {
    if (!this.disposed && this.#position) this.#commands.run(this.#update, undefined);
  }

  /** Called after the editor has refreshed its own geometry, without fabricating a mouse move. */
  public refresh(): void {
    if (!this.disposed && this.#position) this.#commands.run(RefreshPointerCommand, undefined);
  }

  #publish(position: Readonly<P> | undefined): void {
    const hit = position && this.#commands.runWithoutMutationAuthority(() => this.hit(position));
    this.#position = position;
    this.#current = hit;
    this.#commands.runWithoutMutationAuthority(() => {
      for (const listener of this.#listeners) {
        try {
          listener(position, hit);
        } catch (error) {
          this.#platform.warn('Pointer listener failed.', error);
        }
      }
    });
  }
}
