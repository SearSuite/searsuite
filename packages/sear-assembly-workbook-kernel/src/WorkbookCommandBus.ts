import {
  type WorkbookCommandDefinition,
  type WorkbookCommandDefinitionResult,
  type WorkbookCommandInput,
} from './WorkbookCommandDefinition';
import { CommandExecutionPhase, type CommandExecutionEvent } from '@searsuite/sear-foundation-common';
import { CommandBusRuntime } from '@searsuite/sear-assembly-commands';

/** Observer invoked when workbook command execution starts, completes or fails. */
export type WorkbookCommandListener = (event: WorkbookCommandEvent) => void;

/** Lifecycle event emitted by the workbook command bus for diagnostics and host UI. */
export type WorkbookCommandEvent = CommandExecutionEvent;

/** Factory installed by the workbook assembly to run one typed command. */
export type WorkbookCommandHandler<Definition extends WorkbookCommandDefinition<unknown, unknown>> = (
  input: WorkbookCommandInput<Definition>,
) => WorkbookCommandDefinitionResult<Definition>;

/** Optional diagnostics hooks used by the workbook command bus. */
export interface WorkbookCommandBusOptions {
  /** Receives non-fatal command-boundary diagnostics. */
  readonly warn?: (message: string, ...details: unknown[]) => void;
}

/** Public workbook response. Asynchronous handlers expose success only after resolving. */
export type WorkbookCommandResponse<Value> = Value extends PromiseLike<infer Output>
  ? Promise<{ readonly success: true; readonly result: Output }>
  : { readonly success: true; readonly result: Value };

/** Editor-scoped command bus for workbook-level sheet-list actions. */
export class WorkbookCommandBus {
  public static readonly symbol = Symbol.for('WorkbookCommandBus');
  readonly #runtime: CommandBusRuntime<
    WorkbookCommandDefinition<unknown, unknown>,
    (input: unknown) => unknown,
    WorkbookCommandEvent
  >;
  readonly #options: WorkbookCommandBusOptions;
  public constructor(options: WorkbookCommandBusOptions = {}) {
    this.#options = options;
    this.#runtime = new CommandBusRuntime(
      'WorkbookCommandBus',
      (message, ...details) => options.warn?.(message, ...details),
      this,
    );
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
  public register<Definition extends WorkbookCommandDefinition<unknown, unknown>>(
    definition: Definition,
    handler: WorkbookCommandHandler<Definition>,
  ): () => void {
    return this.#runtime.register(definition, handler as (input: unknown) => unknown);
  }
  public run<Definition extends WorkbookCommandDefinition<unknown, unknown>>(
    definition: Definition,
    input: WorkbookCommandInput<Definition>,
  ): WorkbookCommandResponse<WorkbookCommandDefinitionResult<Definition>> {
    const registration = this.#runtime.get(definition);
    const { id } = definition;
    if (registration.definition !== definition) {
      this.#options.warn?.(`WorkbookCommandBus received a recreated command definition for ${id}.`, {
        registered: registration.definition,
        received: definition,
      });
    }
    return this.#runtime.execute(id, () => {
      const result = registration.handler(input) as WorkbookCommandDefinitionResult<Definition>;
      if (result && typeof (result as unknown as PromiseLike<unknown>).then === 'function') {
        return Promise.resolve(result).then(
          (value) => {
            this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id });
            return { success: true, result: value };
          },
          (error) => {
            this.#runtime.notify({ phase: CommandExecutionPhase.Failed, id, error });
            throw error;
          },
        ) as WorkbookCommandResponse<WorkbookCommandDefinitionResult<Definition>>;
      }
      this.#runtime.notify({ phase: CommandExecutionPhase.Completed, id });
      return { success: true, result } as WorkbookCommandResponse<WorkbookCommandDefinitionResult<Definition>>;
    });
  }
  public subscribe(listener: WorkbookCommandListener): () => void {
    return this.#runtime.subscribe(listener);
  }
  public has(definition: WorkbookCommandDefinition<unknown, unknown> | string): boolean {
    return this.#runtime.has(definition);
  }
  public getRegisteredCommands(): readonly WorkbookCommandDefinition<unknown, unknown>[] {
    return this.#runtime.getRegisteredCommands();
  }
  public getRegisteredCommandIds(): readonly string[] {
    return this.#runtime.getRegisteredCommandIds();
  }
  public destroy(): void {
    this.#runtime.destroy();
  }
}
