import { type CommandDefinition, defineCommand } from '@searsuite/sear-foundation-common';

import { type DocCommandResult } from './DocEditorCommand';

/** Stable doc command identifier carrying its input and result contract. */
export type DocCommandDefinition<Input, Result extends DocCommandResult = DocCommandResult> = CommandDefinition<
  'doc',
  Input,
  Result
>;

/** Extracts the input contract from a typed document command definition. */
export type DocCommandInput<Definition> = Definition extends DocCommandDefinition<infer Input, DocCommandResult>
  ? Input
  : never;

/** Extracts the result contract from a typed document command definition. */
export type DocCommandDefinitionResult<Definition> = Definition extends DocCommandDefinition<unknown, infer Result>
  ? Result
  : never;

/** Creates an immutable, feature-owned document command contract. */
export function defineDocCommand<Input = void, Result extends DocCommandResult = DocCommandResult>(
  id: string,
): DocCommandDefinition<Input, Result> {
  return defineCommand<'doc', Input, Result>(id);
}
