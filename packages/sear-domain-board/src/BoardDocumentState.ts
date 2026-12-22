/** Built-in resource kinds that may appear on a Board. */
export enum BoardNodeType {
  Doc = 'doc',
  Sheet = 'sheet',
  Board = 'board',
}

/** Persisted bounds in Board world coordinates. */
export interface BoardNodeGeometry {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly zIndex: number;
}

/** One spatial reference to an independently owned editor resource. */
export interface BoardNode extends BoardNodeGeometry {
  readonly id: string;
  readonly type: string;
  readonly resourceId: string;
}

/** Durable Board state; viewport and mounted presentations are local session state. */
export interface BoardDocumentState {
  readonly nodes: readonly BoardNode[];
}

/** Host-owned storage reads independently persisted editor resources as detached serializable values. */
export interface BoardResourceReader {
  read(reference: Pick<BoardNode, 'type' | 'resourceId'>): unknown;
}

/** Compares the independently owned source identity of two placements. */
export function sameBoardResource(left: BoardNode, right: BoardNode): boolean {
  return left.type === right.type && left.resourceId === right.resourceId;
}
