import { ValidatedDocumentCollection } from '@searsuite/sear-domain-state';
import { SearError } from '@searsuite/sear-foundation-error';
import { type BoardNode, type BoardDocumentState } from './BoardDocumentState';

/** Board-owned records reuse the common validated collection and write lock. */
export class BoardNodeCollection extends ValidatedDocumentCollection<BoardNode> {
  public constructor(state: BoardDocumentState) {
    super(state.nodes, {
      validate: validateBoardNode,
      invalidState: () => new SearError('Invalid Board node collection.'),
      duplicateId: (id) => new SearError('Duplicate Board node id.', { id }),
      lockedState: () => new SearError('Board nodes may only change through a command transaction.'),
    });
  }

  /** Copies the validated collection for independent prospective reduction. */
  public clone(): BoardNodeCollection {
    return new BoardNodeCollection(this.snapshot());
  }

  /** Returns a detached, deterministic document snapshot. */
  public snapshot(): BoardDocumentState {
    return { nodes: this.list() };
  }
}

/** Validates and normalizes a persisted placement without retaining the input object. */
export function validateBoardNode(node: BoardNode): BoardNode {
  if (
    !node ||
    typeof node.id !== 'string' ||
    !node.id.trim() ||
    typeof node.resourceId !== 'string' ||
    !node.resourceId.trim() ||
    typeof node.type !== 'string' ||
    !node.type.trim() ||
    ![node.x, node.y, node.width, node.height, node.zIndex].every(Number.isFinite) ||
    node.width <= 0 ||
    node.height <= 0 ||
    !Number.isFinite(node.x + node.width) ||
    !Number.isFinite(node.y + node.height)
  ) {
    throw new SearError('Invalid Board node.', { node });
  }
  const { id, resourceId, type, x, y, width, height, zIndex } = node;
  return { id, resourceId, type, x, y, width, height, zIndex };
}
