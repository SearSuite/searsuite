import { commandLifecycleReceipt, type PublicCommandResult } from './CommandExecutionResult';
import { SearError } from '@searsuite/sear-foundation-error';
import { ScopedRegistry, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { CommandExecutionPhase } from '@searsuite/sear-foundation-common';
import { warnIfSyntheticCommandDefinition } from '@searsuite/sear-assembly-plugin';
import { CommandBusRuntime } from './CommandBusRuntime';

import {
  type DocCommandContext,
  type DocCommandEvent,
  type DocCommandFactory,
  type DocCommandListener,
  type DocCommandResult,
  type DocEditorCommand,
} from './DocEditorCommandTypes';
import {
  type DocCommandDefinition,
  type DocCommandDefinitionResult,
  type DocCommandInput,
} from './DocCommandDefinition';
import { DocCommandDispatcher } from './DocCommandDispatcher';

/**
 * Per-editor entry point for typed document commands.
 *
 * Features register a definition and a factory during editor setup. A host or
 * input handler calls `run` with that definition and typed input; the bus
 * creates the command, dispatches it, and emits started, completed, or failed
 * events. The bus must be bound to an editor context before commands can run.
 */
@Injectable()
export class DocCommandBus extends ScopedRegistry {
  public static readonly symbol = Symbol.for('DocCommandBus');
  readonly #runtime: CommandBusRuntime<
    DocCommandDefinition<unknown, DocCommandResult>,
    (input: unknown) => DocEditorCommand<DocCommandResult>,
    DocCommandEvent
  >;
  readonly #dispatcher = new DocCommandDispatcher();
  readonly #warn: (message: string, ...details: unknown[]) => void;
  #context: DocCommandContext | undefined;
  #prepareResult: ((result: DocCommandResult) => void) | undefined;

  /** Creates the editor-local command bus. */
  constructor(@Inject(Platform.symbol) platform?: Platform) {
    super();
    this.#warn = (message, ...details) => platform?.warn?.(message, ...details);
    this.#runtime = new CommandBusRuntime('DocCommandBus', this.#warn, this);
  }
  public bind(context: DocCommandContext): void {
    this.#runtime.assertLive();
    if (this.#context) throw new SearError('DocCommandBus is already bound to an editor.');
    this.#context = context;
  }
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#runtime.enforceRegistrationBoundary(this, assertWrite);
  }
  public isExecuting(): boolean {
    return this.#runtime.isExecuting();
  }
  public runWithoutMutationAuthority<Value>(callback: () => Value): Value {
    return this.#runtime.runWithoutMutationAuthority(callback);
  }
  /** Executes a command through its owning editor dispatcher. */
  public run<Definition extends DocCommandDefinition<unknown, DocCommandResult>>(
    definition: Definition,
    input: DocCommandInput<Definition>,
  ): PublicCommandResult<DocCommandDefinitionResult<Definition>> {
    const registration = this.#runtime.get(definition);
    const { id } = definition;
    if (registration.definition !== definition) warnIfSyntheticCommandDefinition('DocCommandBus', id, this.#warn);
    const context = this.#context;
    if (!context) throw new SearError(`DocCommandBus cannot run ${id} before it is bound to an editor.`);
    return this.#runtime.execute(id, () => {
      const command = registration.handler(input);
      if (command.id !== id)
        throw new SearError(`DocCommandBus factory for ${id} created a command with mismatched id ${command.id}.`);
      const result = this.#dispatcher.execute(context, command);
      this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id, result: commandLifecycleReceipt(result) });
      return result as PublicCommandResult<DocCommandDefinitionResult<Definition>>;
    });
  }
  /** Apply feature-specific transaction metadata to commands registered in this synchronous scope. */
  public withResultContribution(prepare: (result: DocCommandResult) => void, register: () => void): void {
    const previous = this.#prepareResult;
    this.#prepareResult = prepare;
    try {
      register();
    } finally {
      this.#prepareResult = previous;
    }
  }

  public register<Definition extends DocCommandDefinition<unknown, DocCommandResult>>(
    definition: Definition,
    factory: DocCommandFactory<Definition>,
  ): () => void {
    const create = factory as (input: unknown) => DocEditorCommand<DocCommandResult>;
    const prepare = this.#prepareResult;
    if (!prepare) return this.recordRegistration(this.#runtime.register(definition, create));
    return this.recordRegistration(this.#runtime.register(definition, (input) => {
      const command = create(input);
      return {
        id: command.id,
        execute(context) {
          const result = command.execute(context);
          prepare(result);
          return result;
        },
      };
    }));
  }
  public subscribe(listener: DocCommandListener): () => void {
    return this.#runtime.subscribe(listener);
  }
  public has(definition: DocCommandDefinition<unknown, DocCommandResult> | string): boolean {
    return this.#runtime.has(definition);
  }
  public getRegisteredCommands(): readonly DocCommandDefinition<unknown, DocCommandResult>[] {
    return this.#runtime.getRegisteredCommands();
  }
  public getRegisteredCommandIds(): readonly string[] {
    return this.#runtime.getRegisteredCommandIds();
  }
  public destroy(): void {
    this.#runtime.destroy();
    this.#context = undefined;
  }
}
