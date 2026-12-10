import { type CommandDefinition, defineCommand } from '@searsuite/sear-foundation-common';

import { type SheetCommandResult } from './SheetCommand';

/** Stable sheet command identifier carrying its input and result contract. */
export type SheetCommandDefinition<Input, Result extends SheetCommandResult = SheetCommandResult> = CommandDefinition<
  'sheet',
  Input,
  Result
>;

/** Extracts the input contract from a typed command definition. */
export type SheetCommandInput<Definition> = Definition extends SheetCommandDefinition<infer Input, SheetCommandResult>
  ? Input
  : never;

/** Extracts the result contract from a typed command definition. */
export type SheetCommandDefinitionResult<Definition> = Definition extends SheetCommandDefinition<unknown, infer Result>
  ? Result
  : never;

/** Creates an immutable, feature-owned command contract. */
export function defineSheetCommand<Input = void, Result extends SheetCommandResult = SheetCommandResult>(
  id: string,
): SheetCommandDefinition<Input, Result> {
  return defineCommand<'sheet', Input, Result>(id);
}
