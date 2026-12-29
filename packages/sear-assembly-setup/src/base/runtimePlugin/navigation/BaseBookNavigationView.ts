import type { NodeProperties, RenderNode } from '@searsuite/sear-render-node';
import type { BaseNavigationTable } from '@searsuite/sear-assembly-base';

/** Logical bounds and visible rows shared by input and painting. */
export interface BaseBookNavigationRow {
  /** Owning table for both table and view rows. */
  readonly tableId: string;
  /** Display label supplied by the book. */
  readonly name: string;
  /** Expansion state of a table row. Absent on view rows. */
  readonly expanded?: boolean;
  /** Identifies a view within its table. Absent on table rows. */
  readonly viewId?: string;
  /** Presentation kind of a view row. Absent on table rows. */
  readonly type?: BaseNavigationTable['views'][number]['type'];
}

/** Visible slice of the pane with the same logical geometry used for hit testing. */
export interface BaseBookNavigationFrame {
  /** Height reserved for the fixed title. */
  readonly header: number;
  /** Height of each table or view row. */
  readonly line: number;
  /** Horizontal inset of the interactive row area. */
  readonly padding: number;
  /** Clipped width available to the navigation pane. */
  readonly width: number;
  /** Vertical extent including the header. */
  readonly height: number;
  /** Rows intersecting the viewport, including partially visible rows. */
  readonly rows: readonly (BaseBookNavigationRow & {
    /** Vertical position relative to the top of the pane. */
    readonly top: number;
    /** Marks the current selection in the projection. */
    readonly selected: boolean;
    /** Indicates whether the pointer is over this row. */
    readonly hovered: boolean;
    /** Indicates membership in the active table. */
    readonly active: boolean;
  })[];
  /** True when the book contains no tables. */
  readonly empty: boolean;
  /** Scrollbar geometry when the rows exceed the available height. */
  readonly thumb?: { readonly top: number; readonly height: number };
}

/** Projects a navigation frame into ordered, editor-local scene nodes. */
export abstract class BaseBookNavigationView {
  /** Identifies the host-selected view in the mount container. */
  public static readonly symbol = Symbol.for('BaseBookNavigationView');
  /** Returns visible nodes, preserving unchanged node identities across frames. */
  public abstract render(frame: BaseBookNavigationFrame): readonly RenderNode<NodeProperties>[];
}
