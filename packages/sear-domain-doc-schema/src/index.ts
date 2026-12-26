/**
 * The JSON protocol shared by standalone and embedded rich documents.
 *
 * @packageDocumentation
 */

import { type CSRMatrixData } from '@searsuite/sear-foundation-common';

/** Persisted rich-document node schema shared by document runtime, commands, and OT. */
export interface NodeSchema {
  /** Stable structural identity for layout, retained render nodes, and collaboration mapping. */
  id?: string | undefined;
  /** Domain node type identifier. */
  type: string;
  /** Node attributes for styles, formatting, and feature-owned metadata. */
  attrs?: Record<string, any>;
  /** Child rich-document nodes. */
  content?: Schema[];
  /** Optional text content for leaf text nodes. */
  text?: string;
}

/** Persisted text-bearing rich-document node schema. */
export interface TextSchema extends NodeSchema {
  text: string;
}

/** Persisted rich-document schema node. */
export type Schema = NodeSchema | TextSchema;

/** Read-only view of a complete node tree for consumers of document snapshots. */
export type ReadonlyDocNodeSchema = Readonly<Omit<Schema, 'attrs' | 'content'>> & {
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly ReadonlyDocNodeSchema[];
};

/** Supported semantic heading ranks, ordered from document title to minor section. */
export enum DocHeadingLevel {
  H1 = 1,
  H2 = 2,
  H3 = 3,
  H4 = 4,
  H5 = 5,
  H6 = 6,
}

/** The serialized heading carries its rank independently of inline typography. */
export interface HeadingSchema extends NodeSchema {
  readonly type: 'heading';
  readonly attrs: { readonly level: DocHeadingLevel } & Record<string, unknown>;
}

/** Semantic marker policy, independent of its renderer. */
export enum DocListKind {
  Bullet = 'bullet',
  Ordered = 'ordered',
}

/** Stable semantic node kinds used by list containers and items. */
export enum DocListNodeType {
  List = 'list',
  Item = 'listItem',
}

/** Persisted list properties, excluding derived item numbers and screen geometry. */
export enum DocListAttribute {
  Kind = 'kind',
  Start = 'start',
}

/** Persisted list styling and optional initial number. */
export interface ListSchema extends NodeSchema {
  readonly type: DocListNodeType.List;
  readonly attrs: { readonly kind: DocListKind; readonly start?: number };
}

/** Persisted item containing text blocks and optional descendant lists. */
export interface ListItemSchema extends NodeSchema {
  readonly type: DocListNodeType.Item;
}

/** Persisted node types belonging to a document table. */
export enum DocTableNodeType {
  Table = 'table',
  Row = 'tableRow',
  HeaderRow = 'tableHeader',
  Cell = 'tableCell',
}

/** Persisted attribute keys for a table's logical dimensions. */
export enum DocTableAttribute {
  Rows = 'rows',
  Columns = 'columns',
  RowHeights = 'rowHeights',
  ColumnWidths = 'columnWidths',
}

/** Sparse format fields indexed by logical table row and column. */
export enum DocTableCellFormatAttribute {
  Fill = 'cellFills',
  Border = 'cellBorders',
  VerticalAlignment = 'cellVerticalAlignments',
}

/** JSON representation of the one-row CSR matrices used for Sheet dimensions. */
export interface TableAxisCSR extends CSRMatrixData<number> {
  /** Matrix shape, with one matrix row and one column per logical table row or column. */
  shape: [1, number];
  /** Size in logical pixels returned for absent entries. */
  defaultValue: number;
}

/** Persisted table dimensions, independent of the selected table renderer. */
export interface TableAttrs extends Record<string, unknown>, Partial<Record<DocTableCellFormatAttribute, CSRMatrixData<unknown>>> {
  /** Number of logical rows. */
  [DocTableAttribute.Rows]?: number;
  /** Number of logical columns. */
  [DocTableAttribute.Columns]?: number;
  /** Sparse requested row heights. Omit to use renderer defaults. */
  [DocTableAttribute.RowHeights]?: TableAxisCSR;
  /** Sparse column widths. Omit to use renderer defaults. */
  [DocTableAttribute.ColumnWidths]?: TableAxisCSR;
}

/** Persisted attribute keys of a table cell. */
export enum DocTableCellAttribute {
  RowSpan = 'rowspan',
  ColumnSpan = 'colspan',
  BackgroundColor = 'backgroundColor',
}

/** Persisted attributes of a table cell, including its logical span. */
export interface TableCellAttrs extends Record<string, unknown> {
  /** Number of logical rows occupied, including the anchor row. Defaults to 1. */
  [DocTableCellAttribute.RowSpan]?: number;
  /** Number of logical columns occupied, including the anchor column. Defaults to 1. */
  [DocTableCellAttribute.ColumnSpan]?: number;
  [DocTableCellAttribute.BackgroundColor]?: string;
}

/** A table cell stores content once, at the top-left anchor of its span. */
export interface TableCellSchema extends NodeSchema {
  type: `${DocTableNodeType.Cell}`;
  attrs?: TableCellAttrs;
}

/** Physical cells in column order. Grid positions covered by a span have no child node. */
export interface TableRowSchema extends NodeSchema {
  type: `${DocTableNodeType.Row | DocTableNodeType.HeaderRow}`;
  content?: TableCellSchema[];
}

/** Persisted table rows in logical row order, including rows fully covered by earlier spans. */
export interface TableSchema extends NodeSchema {
  type: `${DocTableNodeType.Table}`;
  attrs?: TableAttrs;
  content?: TableRowSchema[];
}
