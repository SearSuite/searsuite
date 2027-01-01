import { commandLifecycleReceipt, type CommandExecutionResult, type PublicCommandResult } from './CommandExecutionResult';
import { SearError } from '@searsuite/sear-foundation-error';
import { ScopedRegistry, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { CommandExecutionPhase, type CommandExecutionEvent } from '@searsuite/sear-foundation-common';
import { warnIfSyntheticCommandDefinition } from '@searsuite/sear-assembly-plugin';
import { CommandBusRuntime } from './CommandBusRuntime';
import {
  type SheetCommand,
  SheetCommandDispatcher,
  type SheetCommandContext,
  type SheetCommandResult,
} from './SheetCommand';
import {
  type SheetCommandDefinition,
  type SheetCommandDefinitionResult,
  type SheetCommandInput,
} from './SheetCommandDefinition';

/** Factory installed by a feature plugin to create a command from typed input. */
export type SheetCommandFactory<Definition extends SheetCommandDefinition<unknown, SheetCommandResult>> = (
  input: SheetCommandInput<Definition>,
) => SheetCommand<SheetCommandDefinitionResult<Definition>>;

/** Observer invoked when command execution starts, completes or fails. */
export type SheetCommandListener = (event: SheetCommandEvent) => void;

/** Lifecycle event emitted by the command bus for diagnostics and host UI. */
export interface SheetCommandEvent extends CommandExecutionEvent {
  /** Result returned by a completed command. */
  readonly result?: CommandExecutionResult<boolean | undefined>;
}

/**
 * The only supported execution entry point for sheet user and program actions.
 * Hosts bind it to one editor instance after the Core has been created.
 */
@Injectable()
export class SheetCommandBus extends ScopedRegistry {
  public static readonly symbol = Symbol.for('SheetCommandBus');
  readonly #runtime: CommandBusRuntime<
    SheetCommandDefinition<unknown, SheetCommandResult>,
    (input: unknown) => SheetCommand<SheetCommandResult>,
    SheetCommandEvent
  >;
  readonly #dispatcher = new SheetCommandDispatcher();
  readonly #warn: (message: string, ...details: unknown[]) => void;
  #historyGroup: SheetCommandResult['historyGroup'];
  #groupSequence = 0;
  #context: SheetCommandContext | undefined;

  /** Creates the editor-local command bus. */
  constructor(@Inject(Platform.symbol) platform?: Platform) {
    super();
    this.#warn = (message, ...details) => platform?.warn?.(message, ...details);
    this.#runtime = new CommandBusRuntime('SheetCommandBus', this.#warn, this);
  }
  public bind(context: SheetCommandContext): void {
    this.#runtime.assertLive();
    if (this.#context) throw new SearError('SheetCommandBus is already bound to an editor.');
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
  /** Group synchronous, independently dispatched edits from one user confirmation into one undo step. */
  public withHistoryGroup(apply: () => void): void {
    if (this.#historyGroup) return apply();
    this.#historyGroup = { id: `sheet-command-group:${++this.#groupSequence}`, phase: 'append' };
    try {
      apply();
    } finally {
      this.#historyGroup = undefined;
    }
  }

  /** Executes a command through its owning editor dispatcher. */
  public run<Definition extends SheetCommandDefinition<unknown, SheetCommandResult>>(
    definition: Definition,
    input: SheetCommandInput<Definition>,
  ): PublicCommandResult<SheetCommandDefinitionResult<Definition>, boolean | undefined> {
    const registration = this.#runtime.get(definition);
    const { id } = definition;
    if (registration.definition !== definition) warnIfSyntheticCommandDefinition('SheetCommandBus', id, this.#warn);
    const context = this.#context;
    if (!context) throw new SearError(`SheetCommandBus cannot run ${id} before it is bound to an editor.`);
    const group = this.isExecuting() ? undefined : this.#historyGroup;
    return this.#runtime.execute(id, () => {
      const command = registration.handler(input);
      if (command.id !== id)
        throw new SearError(`SheetCommandBus factory for ${id} created a command with mismatched id ${command.id}.`);
      const result = this.#dispatcher.execute(context, command, group);
      if (result.completion) {
        void result.completion.then(
          () => this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id, result: commandLifecycleReceipt(result) }),
          (error) => this.#runtime.notify({ phase: CommandExecutionPhase.Failed, id, error }),
        );
      } else this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id, result: commandLifecycleReceipt(result) });
      return result as PublicCommandResult<SheetCommandDefinitionResult<Definition>, boolean | undefined>;
    });
  }
  public register<Definition extends SheetCommandDefinition<unknown, SheetCommandResult>>(
    definition: Definition,
    factory: SheetCommandFactory<Definition>,
  ): () => void {
    return this.recordRegistration(this.#runtime.register(definition, factory as (input: unknown) => SheetCommand<SheetCommandResult>));
  }
  public subscribe(listener: SheetCommandListener): () => void {
    return this.#runtime.subscribe(listener);
  }
  public has(definition: SheetCommandDefinition<unknown, SheetCommandResult> | string): boolean {
    return this.#runtime.has(definition);
  }
  public getRegisteredCommands(): readonly SheetCommandDefinition<unknown, SheetCommandResult>[] {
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
