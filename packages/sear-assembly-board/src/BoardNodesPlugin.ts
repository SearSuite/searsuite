import { StatePlugin } from '@searsuite/sear-domain-state';
import { BoardNodeCollection, type BoardDocumentState, type BoardNode } from '@searsuite/sear-domain-board';
import { SearError } from '@searsuite/sear-foundation-error';
import { type UpdateBoardNodeInput } from './BoardCommands';

export enum BoardNodeOperationType {
  Add = 'add',
  Remove = 'remove',
  Update = 'update',
}

export type BoardNodeOperation =
  | { readonly type: BoardNodeOperationType.Add; readonly node: BoardNode }
  | { readonly type: BoardNodeOperationType.Remove; readonly id: string }
  | { readonly type: BoardNodeOperationType.Update; readonly input: UpdateBoardNodeInput };

/** Owns durable spatial records; each transaction reduces a detached collection. */
export class BoardNodesPlugin extends StatePlugin<BoardNodeCollection, BoardNodeOperation> {
  public static readonly symbol = Symbol.for('BoardNodesPlugin');

  public constructor(state: BoardDocumentState) {
    const nodes = new BoardNodeCollection(state);
    nodes.lockMutations();
    super(nodes);
  }

  public apply(nodes: BoardNodeCollection, operation: BoardNodeOperation): BoardNodeCollection {
    switch (operation.type) {
      case BoardNodeOperationType.Add:
        if (nodes.get(operation.node.id)) throw new SearError('Duplicate Board node id.', { id: operation.node.id });
        nodes.set(operation.node);
        break;
      case BoardNodeOperationType.Remove:
        if (!nodes.get(operation.id)) throw new SearError('Unknown Board node.', { id: operation.id });
        nodes.delete(operation.id);
        break;
      case BoardNodeOperationType.Update: {
        const { id, geometry } = operation.input;
        const node = nodes.get(id);
        if (!node) throw new SearError('Unknown Board node.', { id });
        const { x = node.x, y = node.y, width = node.width, height = node.height, zIndex = node.zIndex } = geometry;
        nodes.set({ ...node, x, y, width, height, zIndex });
        break;
      }
    }
    return nodes;
  }
}
