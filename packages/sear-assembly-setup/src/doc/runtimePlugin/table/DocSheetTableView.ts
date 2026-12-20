import { DocRenderEngine } from '@searsuite/sear-render-engine';
import { RenderDocCommand } from '../../DocViewCommands';
import { type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { defineDocCommand, DocCommandBus } from '@searsuite/sear-assembly-commands';
import { RedoDocCommand, ReplaceDocTableCellContentCommand, UndoDocCommand } from '@searsuite/sear-assembly-doc';
import { type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocCursorDirection, DocNavigationGranularity, TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';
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

  public constructor() {
    super(new PluginKey('DocSheetTableView'));
  }

  public static registerServices({ container }: DocViewServiceContext): void {
    if (!container.resolve<DocCommandBus>(DocCommandBus.symbol).has(ReplaceDocTableCellContentCommand)) {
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
    this.#dirty = container.resolve(FrameDirtyTracker.symbol);
    const input = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
    this.#releaseInputOwner = input.registerEmbeddedInputOwner({
      isActive: () => this.#getActiveTable() !== undefined,
      getCaret: () => this.#getActiveTable()?.getEditCaret(),
      text: {
        onTextInput: (event) => this.#handleTextInput(event),
        onDelete: () => this.#sendInput({ kind: 'delete', direction: 'backward' }),
      },
      keyboard: {
        onEdit: () => this.#runEdit({ type: 'open' }),
        onEnter: () => this.#finishEdit(true),
        onEscape: () => {
          if (!this.#getActiveTable()?.isEditing()) return false;
          this.#finishEdit(false);
          return true;
        },
        onTextLineBreak: () => this.#sendInput({ kind: 'softEnter' }),
        onSoftEnter: () => this.#sendInput({ kind: 'softEnter' }),
        onTextNavigation: (intent) => {
          const shiftKey = intent.shiftKey ?? false;
          if (intent.granularity === DocNavigationGranularity.Word) {
            this.#sendInput({ kind: 'wordBoundary', boundary: intent.direction === DocCursorDirection.Left ? 'previous' : 'next', shiftKey });
          } else if (intent.granularity === DocNavigationGranularity.Line) {
            this.#sendInput({ kind: 'lineBoundary', boundary: intent.direction === DocCursorDirection.Left ? 'start' : 'end', shiftKey });
          } else this.#sendInput({ kind: 'arrow', direction: intent.direction, shiftKey });
        },
        onTextDelete: (intent) => this.#sendInput({ kind: 'delete', direction: intent.direction, byWord: intent.granularity === DocNavigationGranularity.Word }),
        onSelectAll: () => this.#sendInput({ kind: 'selectAll' }),
        onUndo: () => {
          if (this.#getActiveTable()?.isEditing()) this.#sendKey('z', true);
          else if (runtime.commands.has(UndoDocCommand)) runtime.commands.run(UndoDocCommand, undefined);
        },
        onRedo: () => {
          if (this.#getActiveTable()?.isEditing()) this.#sendKey('z', true, true);
          else if (runtime.commands.has(RedoDocCommand)) runtime.commands.run(RedoDocCommand, undefined);
        },
        onToggleBold: () => this.#sendKey('b', true),
        onToggleItalic: () => this.#sendKey('i', true),
        onToggleUnderline: () => this.#sendKey('u', true),
        onToggleStrikethrough: () => this.#sendKey('x', true, true),
      },
      clipboard: {
        onCopy: () => this.#captureClipboardText(),
        onCut: () => {
          const data = this.#captureClipboardText();
          return data
            ? {
                data,
                commit: () => this.#sendInput({ kind: 'delete', direction: 'backward' }),
              }
            : null;
        },
        onPaste: (data) => {
          const text = data.formats['text/plain'];
          if (text) this.#handleTextInput({ kind: TextInputKind.Text, text });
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
        table.paintInteraction(context, table === active);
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
    if (!table) return undefined;
    const current = this.#scene?.getNodeByNodeKey(table.nodeKey);
    return current instanceof DocSheetTableBlockNode && current.adapter === table.adapter ? current : undefined;
  }

  #captureClipboardText() {
    const text = this.#getActiveTable()?.readSelectedEditText();
    return text ? { formats: { 'text/plain': text } } : null;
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
  }

  #finishEdit(commit: boolean): boolean {
    const table = this.#getActiveTable();
    const runtime = this.#runtime;
    if (!table || !runtime) return true;
    try {
      return table.finishEdit(commit);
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
    if (!table?.startSelection(point)) {
      if (this.#active) {
        this.#active = undefined;
        runtime.commands.run(refreshSheetTableSelection, undefined);
      }
      return;
    }
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
    this.#active = table;
    if ((pointer.clickCount ?? 1) >= 2) this.#runEdit({ type: 'open', point });
    else runtime.commands.run(refreshSheetTableSelection, undefined);
    runtime.input.text.refocus();
    this.#captureDrag(runtime, table, table.isEditing());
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

  #captureDrag(runtime: DocViewRuntime, table: DocSheetTableBlockNode, editing: boolean): void {
    const extend = (view: CoordinatePoint, release: boolean): void => {
      if (this.#scene?.getNodeByNodeKey(table.nodeKey) !== table || !this.#coordinates) return;
      const point = this.#coordinates.viewToWorld(view);
      if (editing) {
        this.#runEdit({ type: 'pointer', input: { type: release ? 'pointerUp' : 'pointerMove', point } });
      } else {
        if (table.extendSelection(point)) runtime.commands.run(refreshSheetTableSelection, undefined);
        if (release) table.endSelection(point);
      }
    };
    this.#stopPointerDrag = runtime.input.pointer.start({
      onMove: ({ view }) => extend(view, false),
      onRelease: ({ view }) => {
        this.#stopPointerDrag = undefined;
        extend(view, true);
      },
    });
  }
}
