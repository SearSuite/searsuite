import { SHEET_CLIPBOARD_MIME_TYPE } from '@searsuite/sear-plugin-clipboard';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocClipboardMime, DocSelectionPointType, DocSelectionUpdateMode, DocTableSelectionMode, DocSelectionType, docPathsEqual, docTextPoint, equalDocSelectionState, getPrimaryDocSelection, isDocTableSelection, isDocTextSelection, type DocTableSelection, type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { CutDocSelectionCommand, CaptureDocClipboardSelectionCommand, SelectDocSelectionGroupCommand, UpdateDocSelectionGestureCommand, SelectAllDocCommand, PasteDocClipboardCommand, MoveDocCursorCommand, DeleteDocBackwardCommand, DeleteDocContentCommand, ClearDocSelectionCommand, ToggleDocBoldCommand, ToggleDocItalicCommand, ToggleDocUnderlineCommand, ToggleDocStrikethroughCommand } from '@searsuite/sear-assembly-doc';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import { DocRenderEngine } from '@searsuite/sear-render-engine';
import { RenderDocCommand } from '../../DocViewCommands';
import { type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { defineDocCommand, DocCommandBus } from '@searsuite/sear-assembly-commands';
import { RedoDocCommand, ReplaceDocTableCellContentsCommand, UndoDocCommand } from '@searsuite/sear-assembly-doc';
import { type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocCursorDirection, DocNavigationGranularity, type TextInputEvent } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type SheetCellEditorPointerInput } from '@searsuite/sear-render';
import { CoordinateTransformer, RenderContext, type CoordinatePoint, type EventWithOffset } from '@searsuite/sear-render-context';
import { CursorEngine } from '@searsuite/sear-render-cursor';
import { PointerCapture } from '@searsuite/sear-render-input';
import { TextShaper } from '@searsuite/sear-render-metrics';
import { FrameDirtyTracker, SceneGraph, ViewportOverlayNode, type NodeProperties } from '@searsuite/sear-render-node';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { addDocEmbeddedPointerListeners, addDocEmbeddedWheelListener, addDocPointerStartCapture } from '../../DocRootEventListeners';
import {
  DocView,
  type DocViewRuntime,
  type DocViewServiceContext,
  type DocViewSetupContext,
} from '../../DocViewContracts';
import { DocCaretViewKey, DocSelectionViewKey } from '../../DocViewKeys';
import { EmbeddedSheetViewExtensionsSymbol, EmbeddedSheetPluginsSymbol, type EmbeddedSheetViewImplementation } from '../../../sheet/embedded/EmbeddedSheetViewExtensions';
import { DocSheetTableBlockNode } from './DocSheetTableBlockNode';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { SheetTableBlockRenderer } from './SheetTableBlockRenderer';

const refreshSheetTableSelection = defineDocCommand<void>('doc.sheetTable.refreshSelection');

type SheetTableEditAction =
  | { readonly type: 'open'; readonly point?: CoordinatePoint }
  | { readonly type: 'input'; readonly input: SheetDocumentInputCommandInput }
  | { readonly type: 'pointer'; readonly input: SheetCellEditorPointerInput };

const editSheetTable = defineDocCommand<SheetTableEditAction>('doc.sheetTable.edit');

/** Selects the Sheet table renderer for this Doc editor through DI. */
@Injectable()
export class DocSheetTableView extends DocView {
  public static readonly symbol = Symbol.for('DocSheetTableView');

  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #scene: SceneGraph<NodeProperties> | undefined;
  #dirty: FrameDirtyTracker | undefined;
  #active: DocSheetTableBlockNode | undefined;
  #stopPointerStart: (() => void) | undefined;
  #stopPointerEvents: (() => void) | undefined;
  #stopWheel: (() => void) | undefined;
  #hovered: DocSheetTableBlockNode | undefined;
  #lastPointer: DocPointerInput | undefined;
  #hoverPoint: CoordinatePoint | undefined;
  #stopPointerDrag: (() => void) | undefined;
  #releaseInputOwner: (() => void) | undefined;
  #releasePoint: (() => void) | undefined;
  #input: DocInputBindingRegistry | undefined;

  public constructor() {
    super(new PluginKey('DocSheetTableView'));
  }

  public static registerServices({ container }: DocViewServiceContext): void {
    if (!container.resolve<DocCommandBus>(DocCommandBus.symbol).has(ReplaceDocTableCellContentsCommand)) {
      throw new SearError('DocSheetTableView requires DocTableSheetAdapterPlugin.');
    }
    container.registerFactory(
      DocTableBlockRenderer.symbol,
      () =>
        new SheetTableBlockRenderer({
          renderContext: container.resolve(RenderContext.symbol),
          platform: container.resolve(Platform.symbol),
          textShaper: container.resolve(TextShaper.symbol),
          cursorEngine: container.hasBinding(CursorEngine.symbol) ? container.resolve(CursorEngine.symbol) : undefined,
          pointerCapture: container.resolve(PointerCapture.symbol),
          plugins: container.hasBinding(EmbeddedSheetPluginsSymbol)
            ? container.resolve<readonly EmbeddedSheetPluginContribution[]>(EmbeddedSheetPluginsSymbol) : undefined,
          viewExtensions: container.hasBinding(EmbeddedSheetViewExtensionsSymbol)
            ? container.resolve<readonly EmbeddedSheetViewImplementation[]>(EmbeddedSheetViewExtensionsSymbol) : undefined,
          requestContentRender: () => {
            const commands = container.resolve<DocCommandBus>(DocCommandBus.symbol);
            container.resolve<DocRenderEngine>(DocRenderEngine.symbol).invalidateScreenCache();
            if (!commands.isExecuting()) commands.run(RenderDocCommand, undefined);
          },
          requestInteractionRender: () => {
            const commands = container.resolve<DocCommandBus>(DocCommandBus.symbol);
            if (!commands.isExecuting()) commands.run(refreshSheetTableSelection, undefined);
          },
        }),
    );
  }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
    this.#scene = container.resolve(SceneGraph.symbol);
    runtime.extensions.register(DocViewRuntimeCapability.TableSelectionBounds, (selection) => {
      const coordinates = this.#coordinates;
      if (!coordinates) return undefined;
      const visible = coordinates.getVisibleWorldRect();
      const table = this.#scene?.query(new PositionRect(visible.x, visible.y, visible.width, visible.height))
        .find((node): node is DocSheetTableBlockNode => node instanceof DocSheetTableBlockNode &&
          docPathsEqual(selection.tablePath, node.adapter.tablePath));
      if (!table || table.isEditing()) return undefined;
      const bounds = table.adapter.readView()?.readRangeBounds(
        [selection.anchor.row, selection.anchor.column], [selection.head.row, selection.head.column]);
      return bounds && { ...bounds, x: bounds.x + table.x, y: bounds.y + table.y };
    });
    this.#dirty = container.resolve(FrameDirtyTracker.symbol);
    const input = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
    this.#input = input;
    this.#releasePoint = input.registerSelectionPoint((pointer) => {
      const point = this.#coordinates?.viewToWorld(this.#readViewPoint(runtime, pointer));
      return point && this.#findTable(point)?.selectionPoint(point);
    });
    this.#releaseInputOwner = input.registerEmbeddedInputOwner({
      isActive: () => this.#getActiveTable() !== undefined,
      getCaret: () => this.#getActiveTable()?.getEditCaret(),
      text: {
        onTextInput: (event) => this.#handleTextInput(event),
        onDelete: () => { if (this.#getActiveTable()?.isEditing()) this.#sendInput({ kind: 'delete', direction: 'backward' }); else runtime.commands.run(DeleteDocBackwardCommand, undefined); },
      },
      keyboard: {
        onTab: (backward) => this.#navigateTab(backward),
        onEdit: () => this.#runEdit({ type: 'open' }),
        onEnter: () => { if (this.#getActiveTable()?.isEditing()) return this.#finishEdit(true); this.#runEdit({ type: 'open' }); return true; },
        onEscape: () => {
          if (!this.#getActiveTable()?.isEditing()) {
            const view = this.#getActiveTable()?.adapter.readView();
            if (view?.cancelInteraction() || view?.cancelCut()) return true;
            runtime.commands.run(ClearDocSelectionCommand, undefined); return true;
          }
          this.#finishEdit(false);
          return true;
        },
        onTextLineBreak: () => this.#sendInput({ kind: 'softEnter' }),
        onSoftEnter: () => this.#sendInput({ kind: 'softEnter' }),
        onTextNavigation: (intent) => {
          if (!this.#getActiveTable()?.isEditing()) { runtime.commands.run(MoveDocCursorCommand, intent); return; }
          const shiftKey = intent.shiftKey ?? false;
          if (intent.granularity === DocNavigationGranularity.Word) {
            this.#sendInput({ kind: 'wordBoundary', boundary: intent.direction === DocCursorDirection.Left ? 'previous' : 'next', shiftKey });
          } else if (intent.granularity === DocNavigationGranularity.Line) {
            this.#sendInput({ kind: 'lineBoundary', boundary: intent.direction === DocCursorDirection.Left ? 'start' : 'end', shiftKey });
          } else this.#sendInput({ kind: 'arrow', direction: intent.direction, shiftKey });
        },
        onTextDelete: (intent) => {
          if (this.#getActiveTable()?.isEditing()) this.#sendInput({ kind: 'delete', direction: intent.direction, byWord: intent.granularity === DocNavigationGranularity.Word });
          else runtime.commands.run(DeleteDocContentCommand, intent);
        },
        onSelectAll: () => {
          if (this.#getActiveTable()?.isEditing()) { this.#sendInput({ kind: 'selectAll' }); return; }
          runtime.commands.run(SelectAllDocCommand, undefined);
        },
        onUndo: () => {
          if (this.#getActiveTable()?.isEditing()) this.#sendKey('z', true);
          else if (runtime.commands.has(UndoDocCommand)) runtime.commands.run(UndoDocCommand, undefined);
        },
        onRedo: () => {
          if (this.#getActiveTable()?.isEditing()) this.#sendKey('z', true, true);
          else if (runtime.commands.has(RedoDocCommand)) runtime.commands.run(RedoDocCommand, undefined);
        },
        onToggleBold: () => { if (this.#getActiveTable()?.isEditing()) this.#sendKey('b', true); else runtime.commands.run(ToggleDocBoldCommand, undefined); },
        onToggleItalic: () => { if (this.#getActiveTable()?.isEditing()) this.#sendKey('i', true); else runtime.commands.run(ToggleDocItalicCommand, undefined); },
        onToggleUnderline: () => { if (this.#getActiveTable()?.isEditing()) this.#sendKey('u', true); else runtime.commands.run(ToggleDocUnderlineCommand, undefined); },
        onToggleStrikethrough: () => { if (this.#getActiveTable()?.isEditing()) this.#sendKey('x', true, true); else runtime.commands.run(ToggleDocStrikethroughCommand, undefined); },
      },
      clipboard: {
        onCopy: () => {
          const table = this.#getActiveTable();
          const sheet = table?.adapter.readView()?.clipboard.onCopy?.();
          if (table?.isEditing() || !runtime.commands.has(CaptureDocClipboardSelectionCommand)) return sheet ?? null;
          const capture = runtime.commands.run(CaptureDocClipboardSelectionCommand, undefined).capture;
          return capture ? { formats: { ...sheet?.formats, ...capture.data.formats } } : sheet ?? null;
        },
        onCut: () => {
          const table = this.#getActiveTable();
          if (table?.isEditing()) return table.adapter.readView()?.clipboard.onCut?.() ?? null;
          if (!runtime.commands.has(CaptureDocClipboardSelectionCommand) || !runtime.commands.has(CutDocSelectionCommand)) return null;
          const capture = runtime.commands.run(CaptureDocClipboardSelectionCommand, undefined).capture;
          if (!capture) return null;
          const sheet = table?.adapter.readView()?.clipboard.onCopy?.();
          return {
            data: { formats: { ...sheet?.formats, ...capture.data.formats } },
            commit: () => runtime.commands.run(CutDocSelectionCommand, { selection: capture.selection, signature: capture.signature }),
          };
        },
        capturePasteFormat: () => {
          const table = this.#getActiveTable();
          if (!table || table.isEditing()) return undefined;
          const selection = runtime.queries.run(ReadDocSelectionQuery, undefined);
          return {
            type: SHEET_CLIPBOARD_MIME_TYPE,
            isCurrent: () => this.#getActiveTable()?.adapter === table.adapter && !table.isEditing() &&
              equalDocSelectionState(runtime.queries.run(ReadDocSelectionQuery, undefined), selection),
          };
        },
        onPaste: (data) => {
          if (!this.#getActiveTable()?.isEditing() && data.formats[DocClipboardMime.Fragment] && runtime.commands.has(PasteDocClipboardCommand))
            runtime.commands.run(PasteDocClipboardCommand, { data });
          else this.#getActiveTable()?.adapter.readView()?.clipboard.onPaste?.(data);
        },
      },
    });
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(refreshSheetTableSelection, () => ({
      id: refreshSheetTableSelection.id,
      execute: () => ({ pipeline: this.#interactionPipeline(refreshSheetTableSelection.id) }),
    }));
    commands.register(editSheetTable, (action) => ({
      id: editSheetTable.id,
      execute: () => ({
        pipeline: this.#interactionPipeline(editSheetTable.id).addLocalAction(editSheetTable.id, () =>
          this.#applyEditAction(action),
        ),
      }),
    }));
  }

  public start(): void {
    const runtime = this.#runtime;
    if (runtime && runtime.events.engine.inputEnabled === false) return;
    if (!runtime) return;
    this.#stopPointerStart = addDocPointerStartCapture(runtime.platform, runtime.render.context.getRoot(), (pointer) =>
      this.#handlePointerStart(runtime, pointer),
    );
    this.#stopPointerEvents = addDocEmbeddedPointerListeners(
      runtime.platform,
      runtime.render.context.getRoot(),
      (name, pointer) => {
        if (!this.#forwardPointer(name, this.#readViewPoint(runtime, pointer), pointer)) {
          pointer.preventDefault();
          pointer.stopImmediatePropagation?.();
        }
      },
      () => this.#leavePointer(),
    );
    this.#stopWheel = addDocEmbeddedWheelListener(runtime.platform, runtime.render.context.getRoot(), (pointer, delta) => {
      const point = this.#coordinates?.viewToWorld(this.#readViewPoint(runtime, pointer));
      return point ? this.#findTable(point)?.scrollHorizontally(delta) ?? false : false;
    });
  }

  public render(): ViewportOverlayNode[] {
    // Content scene reconciliation precedes this overlay. Refresh pointer-derived
    // presentation after layout, distinct from a native pointer gesture.
    this.#refreshPointer();
    const active = this.#getActiveTable();
    const runtime = this.#runtime;
    if (!runtime || !this.#coordinates || !this.#scene) return [];
    const visible = this.#coordinates.getVisibleWorldRect();
    const tables = this.#scene.query(new PositionRect(visible.x, visible.y, visible.width, visible.height)).filter(
      (node): node is DocSheetTableBlockNode => node instanceof DocSheetTableBlockNode &&
        (node === active || node.hasViewRendering()),
    );
    if (active && !tables.includes(active)) tables.push(active);
    return tables.map((table) => new ViewportOverlayNode({
      nodeKey: `${this.key.key}:interaction:${table.nodeKey}`,
      rect: table.positionRect,
      drawOverlay: (context) => {
        const scroll = runtime.scroll.manager.getState();
        context.translate(table.x - scroll.x, table.y - scroll.y);
        table.paintInteraction(context, table === active || (table.adapter.readView()?.selection.hasSelection() ?? false));
      },
    }));
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#stopPointerDrag?.();
    this.#stopPointerStart?.();
    this.#stopPointerEvents?.();
    this.#stopWheel?.();
    this.#leavePointer();
    this.#releaseInputOwner?.();
    this.#releasePoint?.();
    this.#releasePoint = undefined;
    this.#input = undefined;
    this.#stopPointerDrag = undefined;
    this.#stopPointerStart = undefined;
    this.#stopPointerEvents = undefined;
    this.#stopWheel = undefined;
    this.#releaseInputOwner = undefined;
    this.#dirty = undefined;
    this.#active = undefined;
    this.#runtime = undefined;
    this.#coordinates = undefined;
    this.#scene = undefined;
  }

  #interactionPipeline(name: string): Pipeline {
    const pipeline = Pipeline.fromInvalidation(name, this.key);
    const views = this.#runtime?.layout.core.getViewExtensions();
    for (const key of [DocCaretViewKey, DocSelectionViewKey]) {
      if (views?.get(key)) pipeline.invalidate(name, key);
    }
    return pipeline;
  }

  #getActiveTable(): DocSheetTableBlockNode | undefined {
    const table = this.#active;
    const current = table && this.#scene?.getNodeByNodeKey(table.nodeKey);
    if (current instanceof DocSheetTableBlockNode && current.adapter === table?.adapter && current.isEditing()) return current;
    if (table?.adapter.readView()?.editing.isEditing()) return table;
    const runtime = this.#runtime, coordinates = this.#coordinates;
    if (!runtime || !coordinates) return undefined;
    const state = runtime.queries.run(ReadDocSelectionQuery, undefined);
    const primary = getPrimaryDocSelection(state);
    if (!primary || !isDocTableSelection(primary) || state.selections.length !== 1) return undefined;
    const visible = coordinates.getVisibleWorldRect();
    return this.#scene?.query(new PositionRect(visible.x, visible.y, visible.width, visible.height))
      .find((node): node is DocSheetTableBlockNode => node instanceof DocSheetTableBlockNode &&
        docPathsEqual(primary.tablePath, node.adapter.tablePath));
  }

  #runEdit(action: SheetTableEditAction): void {
    this.#runtime?.commands.run(editSheetTable, action);
    this.#refreshPointer();
  }

  #sendInput(input: SheetDocumentInputCommandInput): void {
    this.#runEdit({ type: 'input', input });
  }

  #sendKey(key: string, ctrlKey = false, shiftKey = false): void {
    this.#sendInput({ kind: 'keyDown', key, ctrlKey, shiftKey });
  }

  #handleTextInput(event: TextInputEvent): void {
    this.#sendInput(event);
  }

  #applyEditAction(action: SheetTableEditAction): void {
    const table = this.#getActiveTable();
    if (!table) return;
    this.#active = table;
    switch (action.type) {
      case 'open':
        table.openEdit(action.point);
        break;
      case 'input':
        table.editInput(action.input);
        break;
      case 'pointer':
        table.editPointer(action.input);
        break;
    }
    if (table.isEditing()) table.adapter.publishDraftSelection();
    else table.adapter.finishDraftSelection();
  }

  #navigateTab(backward: boolean): boolean {
    const table = this.#getActiveTable();
    const view = table?.adapter.readView();
    if (!table || !view?.navigateTab(backward)) return false;
    if (view.editing.isEditing()) table.adapter.publishDraftSelection();
    else table.adapter.finishDraftSelection();
    this.#runtime?.commands.run(refreshSheetTableSelection, undefined);
    this.#refreshPointer();
    return true;
  }

  #finishEdit(commit: boolean): boolean {
    const table = this.#getActiveTable();
    const runtime = this.#runtime;
    if (!table || !runtime) return true;
    try {
      const finished = table.finishEdit(commit);
      if (finished) table.adapter.finishDraftSelection();
      return finished;
    } finally {
      // The render node may change, while the mounted adapter retains the selection.
      const next = this.#getActiveTable();
      if (next) {
        this.#active = next;
        this.#dirty?.mark(new PositionRect(next.x, next.y, next.width, next.height));
      }
      runtime.commands.run(refreshSheetTableSelection, undefined);
      this.#refreshPointer();
    }
  }

  #handlePointerStart(runtime: DocViewRuntime, pointer: DocPointerInput): void {
    if (!this.#coordinates || !this.#scene) return;
    const view = this.#readViewPoint(runtime, pointer);
    if ((pointer.button ?? 0) !== 0) {
      if (!this.#forwardPointer(PlatformEventName.MouseDown, view, pointer)) {
        pointer.preventDefault();
        pointer.stopImmediatePropagation?.();
      }
      return;
    }
    this.#stopPointerDrag?.();
    this.#stopPointerDrag = undefined;
    const point = this.#coordinates.viewToWorld(view);
    let table = this.#findTable(point);
    const scrollbarDrag = table?.startScrollbarDrag(point);
    if (scrollbarDrag) {
      pointer.preventDefault();
      pointer.stopImmediatePropagation?.();
      const stop = runtime.input.pointer.start({
        onMove: ({ view: next }) => { if (this.#coordinates) scrollbarDrag.move(this.#coordinates.viewToWorld(next)); },
        onRelease: () => { scrollbarDrag.end(); this.#stopPointerDrag = undefined; },
      });
      this.#stopPointerDrag = () => { stop(); scrollbarDrag.end(); };
      return;
    }
    const active = this.#getActiveTable();
    const editingHere = active?.isEditing() && active === table && active.containsEditPoint(point);
    if (active?.isEditing() && !editingHere) {
      if (!this.#finishEdit(true)) {
        pointer.preventDefault();
        pointer.stopImmediatePropagation?.();
        runtime.input.text.refocus();
        return;
      }
      table = this.#findTable(point);
    }
    if (!this.#forwardPointer(PlatformEventName.MouseDown, view, pointer)) {
      pointer.preventDefault();
      pointer.stopImmediatePropagation?.();
      return;
    }
    if (editingHere && active) {
      pointer.preventDefault();
      pointer.stopImmediatePropagation?.();
      this.#runEdit({ type: 'pointer', input: { type: 'pointerDown', point, clickCount: pointer.clickCount ?? 1 } });
      runtime.input.text.refocus();
      this.#captureDrag(runtime, active, true);
      return;
    }
    const hit = table?.selectionPoint(point);
    if (!table || !hit || hit.mode !== DocTableSelectionMode.Cells || (pointer.clickCount ?? 1) < 2 ||
      pointer.shiftKey || pointer.metaKey || pointer.ctrlKey) return;
    // Double click enters the existing lightweight Sheet text editor; ordinary selection uses Doc's gesture owner.
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
    const selection: DocTableSelection = { id: '', groupId: '', type: DocSelectionType.Table, tablePath: hit.tablePath,
      mode: DocTableSelectionMode.Cells, anchor: { row: hit.row, column: hit.column }, head: { row: hit.row, column: hit.column } };
    runtime.commands.run(SelectDocSelectionGroupCommand, { selections: [selection], anchor: hit, head: hit, mode: DocSelectionUpdateMode.Replace });
    this.#active = table;
    this.#runEdit({ type: 'open', point });
    runtime.input.text.refocus();
    this.#captureDrag(runtime, table, true);

  }

  #findTable(point: CoordinatePoint): DocSheetTableBlockNode | undefined {
    return this.#scene?.query(new PositionRect(point.x, point.y, 1, 1)).find(
      (node): node is DocSheetTableBlockNode =>
        node instanceof DocSheetTableBlockNode &&
        point.x >= node.x && point.x < node.x + node.width &&
        point.y >= node.y && point.y < node.y + node.height,
    );
  }

  #readViewPoint(runtime: DocViewRuntime, pointer: DocPointerInput): CoordinatePoint {
    const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
    return { x: pointer.viewX - offset.x, y: pointer.viewY - offset.y };
  }

  #forwardPointer(name: string, view: CoordinatePoint, pointer: DocPointerInput): boolean {
    this.#hoverPoint = view;
    this.#lastPointer = pointer;
    return this.#dispatchPointer(name, view, pointer);
  }

  #dispatchPointer(name: string, view: CoordinatePoint, pointer: DocPointerInput): boolean {
    if (!this.#coordinates) return true;
    const point = this.#coordinates.viewToWorld(view);
    const table = this.#findTable(point);
    const previous = this.#hovered;
    this.#hovered = table;
    if (table?.adapter !== previous?.adapter) previous?.leavePointer();
    if (!table) return true;
    return table.dispatchPointer(name, point, this.#pointerOrigin(pointer), (hostView) => {
      const current = this.#scene?.getNodeByNodeKey(table.nodeKey);
      if (!this.#coordinates || !(current instanceof DocSheetTableBlockNode) || current.adapter !== table.adapter) return undefined;
      return current.toSheetPoint(this.#coordinates.viewToWorld(hostView));
    });
  }

  #pointerOrigin(pointer: DocPointerInput): Omit<EventWithOffset, 'offsetX' | 'offsetY'> {
    return {
      clientX: pointer.viewX,
      clientY: pointer.viewY,
      button: pointer.button ?? 0,
      clickCount: pointer.clickCount ?? 1,
      shiftKey: pointer.shiftKey ?? false,
      altKey: pointer.altKey ?? false,
      ctrlKey: pointer.ctrlKey ?? false,
      metaKey: pointer.metaKey ?? false,
      preventDefault: () => pointer.preventDefault(),
      stopPropagation: () => pointer.stopImmediatePropagation?.(),
    };
  }

  #refreshPointer(): void {
    if (!this.#hoverPoint || !this.#lastPointer) return;
    this.#dispatchPointer('pointerRefresh', this.#hoverPoint, this.#lastPointer);
  }

  #leavePointer(): void {
    const previous = this.#hovered;
    this.#hovered = undefined;
    this.#hoverPoint = undefined;
    this.#lastPointer = undefined;
    previous?.leavePointer();
  }

  #captureDrag(runtime: DocViewRuntime, table: DocSheetTableBlockNode, _editing: boolean): void {
    const primary = getPrimaryDocSelection(runtime.queries.run(ReadDocSelectionQuery, undefined));
    const anchor: DocSelectionPoint | undefined = primary && isDocTableSelection(primary)
      ? { type: DocSelectionPointType.Cell, tablePath: primary.tablePath, ...primary.anchor }
      : primary && isDocTextSelection(primary) && primary.draft ? { type: DocSelectionPointType.Cell,
        tablePath: primary.draft.tablePath, row: primary.draft.row, column: primary.draft.column } : undefined;
    let promoted = false;
    const extend = (view: CoordinatePoint, release: boolean): void => {
      if (!this.#coordinates) return;
      const point = this.#coordinates.viewToWorld(view);
      if (!promoted && anchor && !table.containsEditPoint(point)) {
        if (!this.#finishEdit(true)) return;
        promoted = true;
      }
      if (promoted && anchor) {
        const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
        const pointer: DocPointerInput = { viewX: view.x + offset.x, viewY: view.y + offset.y, preventDefault() {} };
        const fallback = runtime.extensions.get(DocViewRuntimeCapability.Interaction);
        const head = this.#input?.resolveSelectionPoint(pointer) ??
          (fallback ? docTextPoint(fallback.resolveCursorFromPointer(pointer)) : undefined);
        if (head) runtime.commands.run(UpdateDocSelectionGestureCommand, { anchor, head, mode: DocSelectionUpdateMode.Extend });
      } else this.#runEdit({ type: 'pointer', input: { type: release ? 'pointerUp' : 'pointerMove', point } });
    };
    this.#stopPointerDrag = runtime.input.pointer.start({
      onMove: ({ view }) => extend(view, false),
      onRelease: ({ view }) => { this.#stopPointerDrag = undefined; extend(view, true); },
    });
  }

}
