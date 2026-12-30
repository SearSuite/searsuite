import { ScopedRegistry } from '@searsuite/sear-foundation-di';
import { CommandBusRuntime } from './CommandBusRuntime';
import {
  CommandExecutionPhase,
  type CommandExecutionEvent,
  type CommandDefinition,
} from '@searsuite/sear-foundation-common';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Scoped dispatch shared by editors with input-only command handlers. */
export abstract class ScopedCommandBus<Scope extends string> extends ScopedRegistry {
  readonly #runtime: CommandBusRuntime<
    CommandDefinition<Scope, unknown, unknown>,
    (input: unknown) => unknown,
    CommandExecutionEvent
  >;

  protected constructor(platform: Platform, name: string) {
    super();
    this.#runtime = new CommandBusRuntime(name, platform.warn.bind(platform), this);
  }

  public register<Input, Result>(
    command: CommandDefinition<Scope, Input, Result>,
    handler: (input: Input) => Result,
  ): () => void {
    return this.recordRegistration(this.#runtime.register(command, handler as (input: unknown) => unknown));
  }

  public run<Input, Result>(
    command: CommandDefinition<Scope, Input, Result>,
    input: Input,
  ): { readonly success: true; readonly result: Result } {
    const { handler } = this.#runtime.get(command);
    return this.#runtime.execute(command.id, () => {
      const result = handler(input) as Result;
      this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id: command.id });
      return { success: true, result };
    });
  }

  public isExecuting(): boolean {
    return this.#runtime.isExecuting();
  }
  public runWithoutMutationAuthority<Value>(callback: () => Value): Value {
    return this.#runtime.runWithoutMutationAuthority(callback);
  }
  public has(command: CommandDefinition<Scope, unknown, unknown> | string): boolean {
    return this.#runtime.has(command);
  }
  public getRegisteredCommandIds(): readonly string[] {
    return this.#runtime.getRegisteredCommandIds();
  }
  public subscribe(listener: (event: CommandExecutionEvent) => void): () => void {
    return this.#runtime.subscribe(listener);
  }
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#runtime.enforceRegistrationBoundary(this, assertWrite);
  }
  public destroy(): void {
    this.#runtime.destroy();
  }
}
