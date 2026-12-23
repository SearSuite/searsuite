import type { Pipeline } from '@searsuite/sear-assembly-plugin';

/** A bounded description of the work that passed the pipeline commit boundary. */
export interface CommandExecutionResult<Success extends boolean | undefined = true> {
  readonly success: Success;
  readonly execution: {
    readonly command: string;
    readonly operationCount: number;
    readonly steps: readonly {
      readonly name: string;
      readonly kind: string;
      readonly owner?: string;
      readonly operationCount?: number;
      readonly sample?: readonly { readonly path: readonly (string | number)[]; readonly actions: readonly string[]; readonly value?: string | number | boolean | null }[];
    }[];
    readonly effects: readonly string[];
  };
}

/** Include operation targets without duplicating entire cell values, snapshots or executable callbacks. */
export function describeCommandExecution(command: string, pipeline: Pipeline, effects: readonly string[]): CommandExecutionResult {
  let operationCount = 0;
  const steps = pipeline.steps.map(({ name, kind, transaction }) => {
    if (!transaction) return Object.freeze({ name, kind });
    const operations = transaction.operations;
    operationCount += operations.length;
    return Object.freeze({
      name, kind, owner: transaction.pluginKey.key, operationCount: operations.length,
      sample: Object.freeze(operations.slice(0, 8).map(op => {
        const actions = Object.keys(op).filter(key => key !== 'p');
        const payload: unknown = Reflect.get(op, actions[0]);
        const after = payload && typeof payload === 'object' && 'value' in payload ? payload.value : payload;
        const scalar = after && typeof after === 'object' && 'value' in after ? after.value : after;
        const value = typeof scalar === 'string' ? scalar.slice(0, 120) : scalar;
        const hasValue = value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean';
        return Object.freeze({ path: Object.freeze([...op.p]), actions: Object.freeze(actions), ...(hasValue ? { value } : {}) });
      })),
    });
  });
  return Object.freeze({ success: true, execution: Object.freeze({ command, operationCount, steps: Object.freeze(steps), effects: Object.freeze([...effects]) }) });
}

/** Public command data and the bounded execution receipt. Executable plans stay inside the dispatcher. */
export type PublicCommandResult<Result, Success extends boolean | undefined = true> =
  Omit<Result, 'pipeline' | 'effects' | 'historyGroup'> & CommandExecutionResult<Success>;

/** Publishes command-owned data without retaining executable steps or internal scheduling metadata. */
export function createPublicCommandResult<
  Result extends { readonly pipeline: Pipeline; readonly effects?: readonly unknown[]; readonly historyGroup?: unknown },
  Success extends boolean | undefined,
>(result: Result, receipt: CommandExecutionResult<Success>, readSuccess?: () => Success): PublicCommandResult<Result, Success> {
  const { pipeline: _pipeline, effects: _effects, historyGroup: _historyGroup, ...data } = result;
  const published = { ...data, ...receipt };
  if (readSuccess) Object.defineProperty(published, 'success', { get: readSuccess });
  Object.freeze(published);
  return published;
}

/** Lifecycle observers receive only the immutable execution receipt. */
export function commandLifecycleReceipt<Success extends boolean | undefined>(result: CommandExecutionResult<Success>): CommandExecutionResult<Success> {
  return Object.freeze({ success: result.success, execution: result.execution });
}
