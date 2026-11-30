import { type CommandDefinition, defineCommand } from '@searsuite/sear-foundation-common';

/** Stable workbook command identifier carrying its input and result contract. */
export type WorkbookCommandDefinition<Input, Result> = CommandDefinition<'workbook', Input, Result>;

/** Extracts the input contract from a typed workbook command definition. */
export type WorkbookCommandInput<Definition> = Definition extends WorkbookCommandDefinition<infer Input, unknown>
  ? Input
  : never;

/** Extracts the result contract from a typed workbook command definition. */
export type WorkbookCommandDefinitionResult<Definition> = Definition extends WorkbookCommandDefinition<
  unknown,
  infer Result
>
  ? Result
  : never;

/** Creates an immutable workbook-owned command contract. */
export function defineWorkbookCommand<Input = void, Result = void>(
  id: string,
): WorkbookCommandDefinition<Input, Result> {
  return defineCommand<'workbook', Input, Result>(id);
}
