type CommandExecutionCallback<T> = () => T;
type CommandExecutionWarningReporter = (message: string, ...details: unknown[]) => void;

let activeCommandId: string | null = null;
let activeOwner: symbol | undefined;
const warnedOperationNames = new Set<string>();
const warnedSyntheticCommandDefinitions = new Set<string>();

// Only the innermost synchronous dispatch owns writes. No editor or bus is retained by this module.
function runInScope<T>(commandId: string | null, owner: symbol | undefined, callback: CommandExecutionCallback<T>): T {
  const previousCommandId = activeCommandId;
  const previousOwner = activeOwner;
  activeCommandId = commandId;
  activeOwner = owner;
  try {
    return callback();
  } finally {
    activeOwner = previousOwner;
    activeCommandId = previousCommandId;
  }
}

/** An unowned command scope supports diagnostics but grants no editor write authority. */
export function runInsideCommandExecution<T>(commandId: string, callback: CommandExecutionCallback<T>, owner?: symbol): T {
  return runInScope(commandId, owner, callback);
}

/** Runs observers without inheriting the enclosing command's mutation authority. */
export function runOutsideCommandExecution<T>(callback: CommandExecutionCallback<T>): T {
  return runInScope(null, undefined, callback);
}

/** A command bus passes its private owner token when deciding whether a write is allowed. */
export function isInsideCommandExecution(owner?: symbol): boolean {
  return activeCommandId !== null && (owner === undefined || owner === activeOwner);
}

export function getActiveCommandId(): string | null {
  return activeCommandId;
}

export function warnIfOutsideCommandExecution(operationName: string, warn?: CommandExecutionWarningReporter): void {
  if (isInsideCommandExecution() || warnedOperationNames.has(operationName)) return;
  warnedOperationNames.add(operationName);
  warn?.(
    `[SearSuite] ${operationName} was invoked outside the command bus. Route user and host operations through commands.run(...).`,
  );
}

export function warnIfSyntheticCommandDefinition(
  busName: string,
  commandId: string,
  warn?: CommandExecutionWarningReporter,
): void {
  const warningKey = `${busName}:${commandId}`;
  if (warnedSyntheticCommandDefinitions.has(warningKey)) return;
  warnedSyntheticCommandDefinitions.add(warningKey);
  warn?.(
    `[SearSuite] ${busName}.run("${commandId}") received a command definition object different from the registered definition. Import and pass the feature-owned exported definition instead of recreating one by id.`,
  );
}
