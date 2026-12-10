declare const commandDefinitionTypes: unique symbol;

/** Immutable command identity carrying its scope, input, and result types. */
export interface CommandDefinition<Scope extends string, Input, Result> {
  /** Stable command id owned by the feature that defines it. */
  readonly id: string;
  /** Compile-time types that distinguish commands even when their ids and payloads match. */
  readonly [commandDefinitionTypes]: {
    readonly scope: Scope;
    readonly input: Input;
    readonly result: Result;
  };
}

/** Creates an immutable command definition with compile-time types and a runtime id. */
export function defineCommand<Scope extends string, Input, Result>(
  id: string,
): CommandDefinition<Scope, Input, Result> {
  return Object.freeze({ id }) as CommandDefinition<Scope, Input, Result>;
}
