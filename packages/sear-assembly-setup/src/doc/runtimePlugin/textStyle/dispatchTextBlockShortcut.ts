import { SetDocTextBlockTypeCommand, ReadDocTextBlockTypeQuery } from '@searsuite/sear-assembly-doc';
import { type DocViewRuntime } from '../../DocViewContracts';

/** Dispatches a registered block shortcut to the active owner, including isolated cell drafts. */
export function dispatchTextBlockShortcut(runtime: DocViewRuntime, shortcut: number, editDraft?: () => void): boolean {
  if (!runtime.commands.has(SetDocTextBlockTypeCommand) || !runtime.queries.has(ReadDocTextBlockTypeQuery)) return false;
  const state = runtime.queries.run(ReadDocTextBlockTypeQuery, undefined);
  const choice = state.choices.find((item) => item.shortcut === shortcut);
  if (!choice) return false;
  if (editDraft) editDraft();
  else if (state.enabled) runtime.commands.run(SetDocTextBlockTypeCommand, { id: choice.id });
  else return false;
  return true;
}
