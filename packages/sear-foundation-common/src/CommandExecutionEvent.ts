import { type CommandExecutionPhase } from './CommandExecutionPhase';

/** Common lifecycle event emitted by editor command buses. */
export interface CommandExecutionEvent {
  /** Stable id of the command being executed. */
  readonly id: string;
  /** Phase represented by the event. */
  readonly phase: CommandExecutionPhase;
  /** Original thrown value when command execution fails. */
  readonly error?: unknown;
}
