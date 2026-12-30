import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, PluginKey, PresentationContributions, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';

/** Logical position on one presentation. The host may attach world or scene information. */
export interface PointerPosition {
  readonly x: number;
  readonly y: number;
}

/** A feature owns its geometry. Only undefined indicates a miss. */
export interface PointerTarget<P extends PointerPosition = PointerPosition, T = unknown> {
  readonly key: string | symbol;
  readonly priority: number;
  readonly hit: (position: P) => T | undefined;
}

/** The winning semantic target, independent of cursor decoration or capture. */
export interface PointerHit {
  readonly key: string | symbol;
  readonly value: unknown;
}

const RefreshPointerCommand = defineCommand<'presentation', void, void>('presentation.pointer.refresh');

type Listener<P> = (position: Readonly<P> | undefined, hit: PointerHit | undefined) => void;

/** One logical pointer per presentation, shared by hover, interaction and cursor contributions. */
@Injectable()
export class PointerPlugin<P extends PointerPosition = PointerPosition> extends PresentationPlugin {
  public static readonly symbol = Symbol.for('PointerPlugin');
  readonly #commands: PresentationCommandBus;
  readonly #platform: Platform;
  readonly #update = defineCommand<'presentation', P | undefined, void>('presentation.pointer.update');
  readonly #targets = new PresentationContributions<PointerTarget<P>>(() => {
    if (this.#position) this.refresh();
  });
  readonly #listeners = new Set<Listener<P>>();
  #position: Readonly<P> | undefined;
  #current: PointerHit | undefined;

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
      this.#targets.clear();
    };
  }

  public get position(): Readonly<P> | undefined {
    return this.#position;
  }

  public get current(): PointerHit | undefined {
    return this.#current;
  }

  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#targets.enforceRegistrationBoundary(assertWrite);
  }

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

  public subscribe(listener: Listener<P>): () => void {
    if (this.disposed) throw new SearError('Pointer plugin has been disposed.');
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  public update(position: P): void {
    if (!this.disposed) this.#commands.run(this.#update, position);
  }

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
