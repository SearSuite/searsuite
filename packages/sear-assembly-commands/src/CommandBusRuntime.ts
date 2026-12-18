import { CommandExecutionPhase, type CommandExecutionEvent } from '@searsuite/sear-foundation-common';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  getCommandObserverEpoch,
  isInsideCommandExecution,
  runInsideCommandExecution,
  runOutsideCommandExecution,
} from '@searsuite/sear-assembly-plugin';

/** Shared command registration, listener lifecycle and mutation authority owned privately by each bus. */
export class CommandBusRuntime<
  Definition extends { readonly id: string },
  Handler,
  Event extends CommandExecutionEvent,
> {
  readonly #name: string;
  readonly #warn: (message: string, ...details: unknown[]) => void;
  #destroyed = false;
  #executionDepth = 0;
  #activeObserverEpoch = 0;
  readonly #listeners = new Set<(event: Event) => void>();
  readonly #registrations = new Map<string, { readonly definition: Definition; readonly handler: Handler }>();
  #assertRegistrationWrite: (() => void) | null = null;

  public constructor(name: string, warn: (message: string, ...details: unknown[]) => void, bus: object) {
    this.#name = name;
    this.#warn = warn;
    Object.defineProperty(bus, 'isExecuting', {
      value: this.isExecuting.bind(this),
      configurable: false,
      writable: false,
    });
    Object.defineProperty(bus, 'runWithoutMutationAuthority', {
      value: this.runWithoutMutationAuthority.bind(this),
      configurable: false,
      writable: false,
    });
  }
  public assertLive(): void {
    if (this.#destroyed) throw new SearError(`${this.#name} has been destroyed.`);
  }
  public enforceRegistrationBoundary(bus: object, assertWrite: () => void): void {
    if (this.#assertRegistrationWrite)
      throw new SearError(
        `${this.#name.replace(/CommandBus$/, '')} command registration boundary is already installed.`,
      );
    this.#assertRegistrationWrite = assertWrite;
    Object.preventExtensions(bus);
  }
  public register(definition: Definition, handler: Handler): () => void {
    this.assertLive();
    this.#assertRegistrationWrite?.();
    const { id } = definition;
    if (this.#registrations.has(id)) throw new SearError(`${this.#name} already has a command registered for ${id}.`);
    Object.freeze(definition);
    const registration = { definition, handler };
    this.#registrations.set(id, registration);
    let disposed = false;
    return () => {
      if (disposed || this.#destroyed || this.#registrations.get(id) !== registration) return;
      this.#assertRegistrationWrite?.();
      disposed = true;
      this.#registrations.delete(id);
    };
  }
  public get(definition: Definition): { readonly definition: Definition; readonly handler: Handler } {
    this.assertLive();
    const registration = this.#registrations.get(definition.id);
    if (!registration) throw new SearError(`${this.#name} has no command registered for ${definition.id}.`);
    return registration;
  }
  public has(definition: Definition | string): boolean {
    this.assertLive();
    return this.#registrations.has(typeof definition === 'string' ? definition : definition.id);
  }
  public getRegisteredCommands(): readonly Definition[] {
    this.assertLive();
    return [...this.#registrations.values()]
      .map(({ definition }) => definition)
      .sort((left, right) => left.id.localeCompare(right.id));
  }
  public getRegisteredCommandIds(): readonly string[] {
    return this.getRegisteredCommands().map(({ id }) => id);
  }
  public subscribe(listener: (event: Event) => void): () => void {
    this.assertLive();
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
  public notify(event: Event): void {
    this.runWithoutMutationAuthority(() => {
      for (const listener of [...this.#listeners]) {
        try {
          listener(event);
        } catch (error) {
          this.#warn(`${this.#name} listener failed during ${event.phase}:${event.id}.`, error);
        }
      }
    });
  }
  public execute<Value>(id: string, run: () => Value): Value {
    return runInsideCommandExecution(id, () => {
      const previousObserverEpoch = this.#activeObserverEpoch;
      this.#activeObserverEpoch = getCommandObserverEpoch();
      this.#executionDepth++;
      try {
        this.notify({ phase: CommandExecutionPhase.Started, id } as Event);
        return run();
      } catch (error) {
        this.notify({ phase: CommandExecutionPhase.Failed, id, error } as Event);
        throw error;
      } finally {
        this.#executionDepth--;
        this.#activeObserverEpoch = previousObserverEpoch;
      }
    });
  }
  public isExecuting(): boolean {
    return (
      this.#executionDepth > 0 && isInsideCommandExecution() && this.#activeObserverEpoch === getCommandObserverEpoch()
    );
  }
  public runWithoutMutationAuthority<Value>(callback: () => Value): Value {
    const previousDepth = this.#executionDepth;
    this.#executionDepth = 0;
    try {
      return runOutsideCommandExecution(callback);
    } finally {
      this.#executionDepth = previousDepth;
    }
  }
  public destroy(): void {
    if (this.#destroyed) return;
    this.#assertRegistrationWrite?.();
    this.#destroyed = true;
    this.#listeners.clear();
    this.#registrations.clear();
  }
}
