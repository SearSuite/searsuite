import { type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { ReplaceDocTableCellContentCommand } from '@searsuite/sear-assembly-doc';
import { type DocTableViewHost, type DocTableViewSnapshot } from './DocTableViewProtocol';

/** Maps the table protocol's cell edit request to its Doc business command. */
export function createDocTableViewHost(
  commands: DocCommandBus,
  snapshot: DocTableViewSnapshot,
  tableIndex: number,
): DocTableViewHost {
  return {
    requestCellEdit(edit) {
      if (edit.revision !== snapshot.revision) return false;
      return commands.run(ReplaceDocTableCellContentCommand, {
        table: snapshot.table,
        tableIndex,
        row: edit.row,
        column: edit.column,
        content: edit.content,
      }).applied;
    },
  };
}
