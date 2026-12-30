import { type SessionStateSnapshot } from '@searsuite/sear-assembly-plugin';
import { defineCommand, type HistoryStatus } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineEventObservation, defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BoardDocumentState, type BoardNode, type BoardNodeGeometry } from '@searsuite/sear-domain-board';

import { OTClone, type BoardOTOperation } from '@searsuite/sear-domain-ot';
import type { EditorDocumentChange } from '@searsuite/sear-assembly-editor-kernel';

export type AddBoardNodeInput = Omit<BoardNode, 'id'> & { readonly id?: string };
export type UpdateBoardNodeInput = { readonly id: string; readonly geometry: Partial<BoardNodeGeometry> };

/** Commands change only Board-owned placements; resource content retains its own owner. */
export const AddBoardNodeCommand = defineCommand<'board', AddBoardNodeInput, string>('board.node.add');
export const RemoveBoardNodeCommand = defineCommand<'board', string, void>('board.node.remove');
export const UpdateBoardNodeCommand = defineCommand<'board', UpdateBoardNodeInput, void>('board.node.update');
/** Updates multiple placements in one Board-owned geometry transaction. */
export const UpdateBoardNodesCommand = defineCommand<'board', readonly UpdateBoardNodeInput[], void>(
  'board.nodes.update',
);
export const ReadBoardDocumentQuery = defineQuery<void, BoardDocumentState>('board.readDocument');
/** Reads the source resource of one placement using the injected storage reader. */
export const ReadBoardResourceQuery = defineQuery<string, unknown>('board.resource.read');
export const ReadBoardNodeQuery = defineQuery<string, BoardNode | null>('board.node.read');
export const BoardDocumentObservation = defineStateObservation<BoardDocumentState>('board.document');

/** Incremental placement changes published after a successful Board commit. */
export type BoardChangesEvent = EditorDocumentChange<BoardOTOperation>;

export const BoardChangesObservation = defineEventObservation<BoardChangesEvent>('board.changes', OTClone);

/** Captures local plugin sessions independently of persisted Board placements. */
export const CaptureBoardSessionStateCommand = defineCommand<'board', void, SessionStateSnapshot>(
  'board.session.capture',
);

/** Replays committed owner operations as an atomic Board edit. Empty stacks return false. */
export const UndoBoardCommand = defineCommand<'board', void, boolean>('board.undo');
export const RedoBoardCommand = defineCommand<'board', void, boolean>('board.redo');
export const ReadBoardHistoryStatusQuery = defineQuery<void, HistoryStatus>('board.history.readStatus');
export const BoardHistoryStatusObservation = defineStateObservation<HistoryStatus>('board.history.status');
