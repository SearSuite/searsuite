import { defineDocCommand, DocCommandBus } from '@searsuite/sear-assembly-commands';
import { type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocCursorDirection, DocNavigationGranularity, TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type SheetCellEditorPointerInput } from '@searsuite/sear-render';
import { CoordinateTransformer, RenderContext, type CoordinatePoint } from '@searsuite/sear-render-context';
import { TextShaper } from '@searsuite/sear-render-metrics';
import { FrameDirtyTracker, SceneGraph, ViewportOverlayNode, type NodeProperties } from '@searsuite/sear-render-node';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { addDocPointerStartCapture } from '../../DocRootEventListeners';
import {
  DocView,
  type DocViewRuntime,
  type DocViewServiceContext,
  type DocViewSetupContext,
} from '../../DocViewContracts';
import { DocCaretViewKey, DocSelectionViewKey } from '../../DocViewKeys';
import { DocSheetTableBlockNode } from './DocSheetTableBlockNode';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { SheetTableBlockRenderer } from './SheetTableBlockRenderer';

const refreshSheetTableSelection = defineDocCommand<void>('doc.sheetTable.refreshSelection');

type SheetTableEditAction =
  | { readonly type: 'open'; readonly point?: CoordinatePoint }
  | { readonly type: 'input'; readonly input: SheetDocumentInputCommandInput }
  | { readonly type: 'pointer'; readonly input: SheetCellEditorPointerInput }
  | { readonly type: 'finish'; readonly commit: boolean };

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
  #stopPointerDrag: (() => void) | undefined;
  #releaseInputOwner: (() => void) | undefined;

  public constructor() {
    super(new PluginKey('DocSheetTableView'));
  }

  public static registerServices({ container }: DocViewServiceContext): void {
    container.registerFactory(
      DocTableBlockRenderer.symbol,
      () =>
        new SheetTableBlockRenderer({
          renderContext: container.resolve(RenderContext.symbol),
          platform: container.resolve(Platform.symbol),
          textShaper: container.resolve(TextShaper.symbol),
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
        onEnter: () => this.#runEdit({ type: 'finish', commit: true }),
        onEscape: () => {
          if (!this.#getActiveTable()?.isEditing()) return false;
          this.#runEdit({ type: 'finish', commit: false });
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
        onUndo: () => this.#sendKey('z', true),
        onRedo: () => this.#sendKey('z', true, true),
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
  }

  public render(): ViewportOverlayNode[] {
    const table = this.#getActiveTable();
    const runtime = this.#runtime;
    if (!runtime || !table) return [];
    return [
      new ViewportOverlayNode({
        nodeKey: `${this.key.key}:selection`,
        rect: table.positionRect,
        drawOverlay: (context) => {
          const scroll = runtime.scroll.manager.getState();
          context.translate(table.x - scroll.x, table.y - scroll.y);
          table.paintInteraction(context);
        },
      }),
    ];
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#stopPointerDrag?.();
    this.#stopPointerStart?.();
    this.#releaseInputOwner?.();
    this.#stopPointerDrag = undefined;
    this.#stopPointerStart = undefined;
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
    return table && this.#scene?.getNodeByNodeKey(table.nodeKey) === table ? table : undefined;
  }

  #captureClipboardText() {
    const text = this.#getActiveTable()?.readSelectedEditText();
    return text ? { formats: { 'text/plain': text } } : null;
  }

  #runEdit(action: SheetTableEditAction): void {
    this.#runtime?.commands.run(editSheetTable, action);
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
      case 'finish': {
        const rect = table.finishEdit(action.commit);
        if (rect) this.#dirty?.mark(new PositionRect(rect.x, rect.y, rect.width, rect.height));
        break;
      }
    }
  }

  #handlePointerStart(runtime: DocViewRuntime, pointer: DocPointerInput): void {
    if ((pointer.button ?? 0) !== 0 || !this.#coordinates || !this.#scene) return;
    this.#stopPointerDrag?.();
    this.#stopPointerDrag = undefined;
    const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
    const point = this.#coordinates.viewToWorld({ x: pointer.viewX - offset.x, y: pointer.viewY - offset.y });
    const table = this.#scene
      .query(new PositionRect(point.x, point.y, 1, 1))
      .find(
        (node): node is DocSheetTableBlockNode =>
          node instanceof DocSheetTableBlockNode &&
          point.x >= node.x &&
          point.x < node.x + node.width &&
          point.y >= node.y &&
          point.y < node.y + node.height,
      );
    const active = this.#getActiveTable();
    if (active?.isEditing()) {
      if (active === table && active.containsEditPoint(point)) {
        pointer.preventDefault();
        pointer.stopImmediatePropagation?.();
        this.#runEdit({
          type: 'pointer',
          input: {
            type: 'pointerDown',
            point,
            clickCount: pointer.clickCount ?? 1,
          },
        });
        runtime.input.text.refocus();
        this.#captureDrag(runtime, active, true);
        return;
      }
      this.#runEdit({ type: 'finish', commit: true });
      if (active.isEditing()) {
        pointer.preventDefault();
        pointer.stopImmediatePropagation?.();
        runtime.input.text.refocus();
        return;
      }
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

  #captureDrag(runtime: DocViewRuntime, table: DocSheetTableBlockNode, editing: boolean): void {
    const extend = (view: CoordinatePoint, release: boolean): void => {
      if (this.#scene?.getNodeByNodeKey(table.nodeKey) !== table || !this.#coordinates) return;
      const point = this.#coordinates.viewToWorld(view);
      if (editing) {
        this.#runEdit({ type: 'pointer', input: { type: release ? 'pointerUp' : 'pointerMove', point } });
      } else if (table.extendSelection(point)) {
        runtime.commands.run(refreshSheetTableSelection, undefined);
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
