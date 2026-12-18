import { type DocCommandBus, type DocCommandDefinition, type DocCommandInput, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { type DocTableCommandSource } from '@searsuite/sear-assembly-doc';
import { type DocTableViewHost, type DocTableViewSnapshot } from './DocTableViewProtocol';

/** Binds the generic table command protocol to the source snapshot and owning Doc dispatcher. */
export function createDocTableViewHost(
  commands: DocCommandBus,
  snapshot: DocTableViewSnapshot,
  tableIndex: number,
): DocTableViewHost {
  return {
    runCommand<Input extends DocTableCommandSource, Result extends DocCommandResult>(
      revision: number,
      definition: DocCommandDefinition<Input, Result>,
      input: Omit<Input, keyof DocTableCommandSource>,
    ): Result | undefined {
      if (revision !== snapshot.revision || !commands.has(definition)) return undefined;
      const bound = { ...input, table: snapshot.table, tableIndex } as DocCommandInput<typeof definition>;
      return commands.run(definition, bound) as Result;
    },
  };
}
