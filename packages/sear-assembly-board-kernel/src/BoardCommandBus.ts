import { CommandBusRuntime } from '@searsuite/sear-assembly-commands';
import {
  CommandExecutionPhase,
  type CommandExecutionEvent,
  type CommandDefinition,
} from '@searsuite/sear-foundation-common';
import { type Platform } from '@searsuite/sear-foundation-platform';

type BoardDefinition<Input, Result> = CommandDefinition<'board', Input, Result>;

/** Board command dispatch uses the same scoped registration and execution authority as other editors. */
export class BoardCommandBus {
  public static readonly symbol = Symbol.for('BoardCommandBus');
  readonly #runtime: CommandBusRuntime<
    BoardDefinition<unknown, unknown>,
    (input: unknown) => unknown,
    CommandExecutionEvent
  >;

  public constructor(platform: Platform) {
    this.#runtime = new CommandBusRuntime('BoardCommandBus', platform.warn.bind(platform), this);
  }

  public register<Input, Result>(
    command: BoardDefinition<Input, Result>,
    handler: (input: Input) => Result,
  ): () => void {
    return this.#runtime.register(command, handler as (input: unknown) => unknown);
  }

  public run<Input, Result>(
    command: BoardDefinition<Input, Result>,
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
  public has(command: BoardDefinition<unknown, unknown> | string): boolean {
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
