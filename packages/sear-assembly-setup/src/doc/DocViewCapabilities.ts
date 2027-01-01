import { type PointerInput } from '@searsuite/sear-render-cursor';
import { type DocTableGridGeometry } from './runtimePlugin/table/DocTableViewProtocol';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type DocCompositionManager } from '@searsuite/sear-assembly-core';
import { type DocCursorPos, type DocTableSelection, type ReadonlyDocNodeSchema } from '@searsuite/sear-domain-doc';
import { type ShortcutContribution, type ShortcutHandlers, type TextInputHandlers } from '@searsuite/sear-render-input';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { defineDocRuntimeCapability } from '@searsuite/sear-assembly-doc';

/** Caret-state capability consumed by document plugins. */
export interface DocCaretStateCapability {
  /** Check whether the current caret should be painted. */
  isVisible(): boolean;
  /** Restart the caret's visibility cycle after an editing interaction. */
  reset(): void;
}

/** Document actions use the shared focus scope and shortcut priority contract. */
export type DocKeyboardHandlerScope = Pick<ShortcutContribution, 'priority' | 'scope'>;

/** Input-binding capability consumed by document plugins. */
export interface DocInputBindingRegistryCapability {
  /** Subscribe to document text input until the returned cleanup runs. */
  registerTextHandlers(handlers: TextInputHandlers): () => void;
  /** Register scoped document shortcuts and return their cleanup function. */
  registerKeyboardHandlers(handlers: ShortcutHandlers, options?: DocKeyboardHandlerScope): () => void;
}

/** Current document viewport model exposed to interaction plugins. */
export interface DocInteractionViewport {
  /** Current logical width of the document viewport. */
  readonly width: number;
  /** Current logical height of the document viewport. */
  readonly height: number;
}

/** Current document content rectangle exposed to interaction plugins. */
export interface DocInteractionContentRect extends DocInteractionViewport {
  /** Horizontal origin of the document's content area. */
  readonly x: number;
  /** Vertical origin of the document's content area. */
  readonly y: number;
}

/** View services exposed to document interaction plugins. */
export interface DocInteractionRuntime {
  /** Return the opaque platform target that owns this view. */
  getRoot(): unknown;
  /** Read the current logical dimensions of the document viewport. */
  getViewport(): DocInteractionViewport;
  /** Read the current placement and size of the document content. */
  getContentRect(): DocInteractionContentRect;
  /** Read the render root's offset for host-to-view coordinate conversion. */
  readRootViewOffset(): { x: number; y: number };
  /** Whether the pointer hits actual editable text rather than the nearest insertion point. */
  hitsText?(input: PointerInput): boolean;
  /** Resolve a normalized pointer event to a logical document cursor position. */
  resolveCursorFromPointer(input: PointerInput): DocCursorPos;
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
