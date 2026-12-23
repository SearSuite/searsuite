import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { SelectDocSelectionGroupCommand, SetDocSelectionCommand } from '@searsuite/sear-assembly-doc';
import { DocSelectionPointType, type DocSelectionUpdateMode, type DocTableSelection } from '@searsuite/sear-domain-doc';
import { type DocCommandBus, type DocQueryRegistry, type DocCommandDefinition, type DocCommandInput, type DocCommandResult, type PublicCommandResult } from '@searsuite/sear-assembly-commands';
import { type DocTableCommandSource } from '@searsuite/sear-assembly-doc';
import { type DocTableViewHost, type DocTableViewSnapshot } from './DocTableViewProtocol';

/** Binds the generic table command protocol to the source snapshot and owning Doc dispatcher. */
export function createDocTableViewHost(
  commands: DocCommandBus,
  queries: DocQueryRegistry,
  snapshot: DocTableViewSnapshot,
  tableIndex: number,
): DocTableViewHost {
  const tablePath = [tableIndex];
  return {
    tablePath,
    readSelection: () => queries.run(ReadDocSelectionQuery, undefined),
    setSelection: (selection) => { if (!snapshot.previewSource) commands.run(SetDocSelectionCommand, { selection }); },
    select(selection: DocTableSelection, mode: DocSelectionUpdateMode): void {
      if (snapshot.previewSource) return;
      commands.run(SelectDocSelectionGroupCommand, { selections: [selection], mode,
        anchor: { type: DocSelectionPointType.Cell, tablePath, ...selection.anchor },
        head: { type: DocSelectionPointType.Cell, tablePath, ...selection.head } });
    },
    runCommand<Input extends DocTableCommandSource, Result extends DocCommandResult>(
      revision: number,
      definition: DocCommandDefinition<Input, Result>,
      input: Omit<Input, keyof DocTableCommandSource>,
    ): PublicCommandResult<Result> | undefined {
      if (snapshot.previewSource || revision !== snapshot.revision || !commands.has(definition)) return undefined;
      const bound = { ...input, table: snapshot.table, tableIndex } as DocCommandInput<typeof definition>;
      return commands.run(definition, bound) as PublicCommandResult<Result>;
    },
  };
}
