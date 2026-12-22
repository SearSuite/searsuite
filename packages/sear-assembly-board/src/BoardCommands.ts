import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BoardDocumentState, type BoardNode, type BoardNodeGeometry } from '@searsuite/sear-domain-board';

export type AddBoardNodeInput = Omit<BoardNode, 'id'> & { readonly id?: string };
export type UpdateBoardNodeInput = { readonly id: string; readonly geometry: Partial<BoardNodeGeometry> };

/** Commands change only Board-owned placements; resource content retains its own owner. */
export const AddBoardNodeCommand = defineCommand<'board', AddBoardNodeInput, string>('board.node.add');
export const RemoveBoardNodeCommand = defineCommand<'board', string, void>('board.node.remove');
export const UpdateBoardNodeCommand = defineCommand<'board', UpdateBoardNodeInput, void>('board.node.update');
export const ReadBoardDocumentQuery = defineQuery<void, BoardDocumentState>('board.readDocument');
/** Reads the source resource of one placement using the injected storage reader. */
export const ReadBoardResourceQuery = defineQuery<string, unknown>('board.resource.read');
export const ReadBoardNodeQuery = defineQuery<string, BoardNode | null>('board.node.read');
export const BoardDocumentObservation = defineStateObservation<BoardDocumentState>('board.document');
