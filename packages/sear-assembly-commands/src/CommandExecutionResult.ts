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
    if (!transaction) return { name, kind };
    const operations = transaction.operations;
    operationCount += operations.length;
    return {
      name, kind, owner: transaction.pluginKey.key, operationCount: operations.length,
      sample: operations.slice(0, 8).map(op => {
        const actions = Object.keys(op).filter(key => key !== 'p');
        const payload: unknown = Reflect.get(op, actions[0]);
        const after = payload && typeof payload === 'object' && 'value' in payload ? payload.value : payload;
        const scalar = after && typeof after === 'object' && 'value' in after ? after.value : after;
        const value = typeof scalar === 'string' ? scalar.slice(0, 120) : scalar;
        const hasValue = value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean';
        return { path: [...op.p], actions, ...(hasValue ? { value } : {}) };
      }),
    };
  });
  return { success: true, execution: { command, operationCount, steps, effects } };
}
