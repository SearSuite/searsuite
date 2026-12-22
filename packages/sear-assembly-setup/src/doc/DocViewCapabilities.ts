import { type DocTableGridGeometry } from './runtimePlugin/table/DocTableViewProtocol';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type DocCompositionManager } from '@searsuite/sear-assembly-core';
import { type DocCursorPos, type DocTableSelection, type ReadonlyDocNodeSchema } from '@searsuite/sear-domain-doc';
import { type KeyboardRouterHandlers, type TextInputHandlers } from '@searsuite/sear-render-input';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { defineDocRuntimeCapability } from '@searsuite/sear-assembly-doc';

/** Caret-state capability consumed by document plugins. */
export interface DocCaretStateCapability {
  isVisible(): boolean;
  reset(): void;
}

/** Determines whether a shortcut belongs to focused content or has first refusal across the editor. */
export enum DocKeyboardHandlerScope {
  FocusedContent = 'focusedContent',
  Editor = 'editor',
}

/** Input-binding capability consumed by document plugins. */
export interface DocInputBindingRegistryCapability {
  registerTextHandlers(handlers: TextInputHandlers): () => void;
  registerKeyboardHandlers(handlers: KeyboardRouterHandlers, scope?: DocKeyboardHandlerScope): () => void;
}

/** Pointer input used by document interaction plugins. */
export interface DocPointerInput {
  readonly viewX: number;
  readonly viewY: number;
  /** Native pointer button number; primary is zero. */
  readonly button?: number;
  /** Selection extension requested by the host. */
  readonly shiftKey?: boolean;
  /** Host alternate modifier used by text-copy drag gestures. */
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  /** Consecutive activation count supplied by the host. */
  readonly clickCount?: number;
  preventDefault(): void;
  /** Claims a native gesture before other root interaction handlers receive it. */
  stopImmediatePropagation?(): void;
}

/** Document pointer-drag lifecycle consumed by interaction plugins. */
export interface DocPointerDragHandlers {
  onStart(input: DocPointerInput): void;
  onMove(input: DocPointerInput): void;
  onEnd(): void;
}

/** Current document viewport model exposed to interaction plugins. */
export interface DocInteractionViewport {
  readonly width: number;
  readonly height: number;
}

/** Current document content rectangle exposed to interaction plugins. */
export interface DocInteractionContentRect extends DocInteractionViewport {
  readonly x: number;
  readonly y: number;
}

/** View services exposed to document interaction plugins. */
export interface DocInteractionRuntime {
  getRoot(): unknown;
  getViewport(): DocInteractionViewport;
  getContentRect(): DocInteractionContentRect;
  readRootViewOffset(): { x: number; y: number };
  resolveCursorFromPointer(input: DocPointerInput): DocCursorPos;
  subscribePointerDrag(handlers: DocPointerDragHandlers): () => void;
}

/** Runtime extension tokens owned by document plugins assembled by editor composition roots. */
export const DocViewRuntimeCapability = {
  CaretState: defineDocRuntimeCapability<DocCaretStateCapability>('doc.feature.caretState'),
  Composition: defineDocRuntimeCapability<DocCompositionManager>('doc.feature.composition'),
  InputBindings: defineDocRuntimeCapability<DocInputBindingRegistryCapability>('doc.feature.inputBindings'),
  /** Optional reserved world-space footer for table chrome. */
  TableChromeFooter: defineDocRuntimeCapability<() => number>('doc.feature.tableChromeFooter'),
  TableGridGeometry: defineDocRuntimeCapability<(table: ReadonlyDocNodeSchema, block: DocBlockLayout) => DocTableGridGeometry | undefined>('doc.feature.tableGridGeometry'),
  TableSelectionBounds: defineDocRuntimeCapability<(selection: DocTableSelection) => PositionRectProps | undefined>('doc.feature.tableSelectionBounds'),
  Interaction: defineDocRuntimeCapability<DocInteractionRuntime>('doc.feature.interaction'),
} as const;
