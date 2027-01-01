import { DocInputBindingRegistry } from '../src/doc/DocInputBindingRegistry';
import { createUpdateCellOTOperation, RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { ReadSheetCellBorderQuery, SheetBorderLineStyle, SheetBorderPreset } from '@searsuite/sear-plugin-cell-border';
import { getPrimaryDocSelection, isDocTableSelection, DocTableSelectionMode } from '@searsuite/sear-domain-doc';
import { resolveDocTableSelectionRange } from '@searsuite/sear-assembly-doc';
import { createDocTextSelectionState, getPrimaryDocTextRange } from '@searsuite/sear-domain-doc';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { SHEET_CLIPBOARD_MIME_TYPE, PasteRangeCommand, SheetPasteMode, decodeSheetClipboardFormats } from '@searsuite/sear-plugin-clipboard';
import { ReadSheetCellDataQuery } from '@searsuite/sear-domain-sheet';
import { SheetCommitObservation } from '@searsuite/sear-assembly-sheet-kernel';
import { ResizeSheetRowsCommand, ResizeSheetColumnsCommand } from '@searsuite/sear-plugin-resize';
import type { InlineStyleState } from '@searsuite/sear-domain-doc';
import { CursorEngine, CursorPlugin, CursorToken, DragPlugin, PointerPlugin, type PointerInput } from '@searsuite/sear-render-cursor';
import { DocSheetTableBlockNode } from '../src/doc/runtimePlugin/table/DocSheetTableBlockNode';
import {
  CommandExecutionPhase,
  DocCommandBus,
  SheetCommandBus,
  SheetQueryRegistry,
  ReadSheetCellStyleQuery,
  defineSheetQuery,
  TransactionPipelineCommand,
  LocalActionCommand,
  defineSheetCommand,
  defineDocCommand,
  type DocCommandResult,
} from '@searsuite/sear-assembly-commands';
import {
  DocCompositionManager,
  DocCursorManager,
  DocRenderOperationType,
  SearCoreDoc,
  type SheetPresentationContext,
} from '@searsuite/sear-assembly-core';
import {
  ClearDocCompositionCommand,
  DeleteDocBackwardCommand,
  DocHistoryStatusObservation,
  DocEditingStatePlugin,
  DocPlugin,
  DocRuntimeCapability,
  DocSelectionObservation,
  DocSelectionSessionStateDefinition,
  DocHistoryPlugin,
  ReadDocBlockInteractionQuery,
  InsertDocTableCommand,
  InsertDocTextCommand,
  LoadDocumentCommand,
  MoveDocCursorCommand,
  RedoDocCommand,
  ReplaceDocTableCellContentsCommand,
  DocTableSheetAdapterPlugin,
  FormatDocTableCellsCommand,
  SheetVerticalAlignment,
  SelectAllDocCommand,
  SelectionPlugin,
  SetDocBoldCommand,
  SetDocCompositionCommand,
  SetDocFontFamilyCommand,
  SetDocFontSizeCommand,
  SetDocItalicCommand,
  SetDocLineSpacingCommand,
  SetDocParagraphSpacingAfterCommand,
  SetDocSelectionCommand,
  SetDocStrikethroughCommand,
  SetDocTextColorCommand,
  SetDocUnderlineCommand,
  SplitDocParagraphCommand,
  ToggleDocBoldCommand,
  ToggleDocItalicCommand,
  ToggleDocStrikethroughCommand,
  ToggleDocUnderlineCommand,
  UndoDocCommand,
  defineDocRuntimeCapability,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
} from '@searsuite/sear-assembly-doc';
import { DocKernel, ReadDocCommittedStateQuery, ReadDocDocumentQuery, ReadDocSelectionQuery, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import {
  Pipeline,
  type EditorCollaborationChannel,
  Plugin,
  PluginKey,
  PluginManager,
  PresentationPlugin,
  SessionStateRegistry,
  SessionStateRestorePhase,
  defineSessionState,
  readSessionState,
} from '@searsuite/sear-assembly-plugin';
import {
  DocCaretViewKey,
  DocContentViewKey,
  DocSheetTableView,
  DocZoomView,
  DefaultEmbeddedSheetViews,
  DefaultEmbeddedSheetPlugins,
  EmbeddedSheetViewExtensionsSymbol,
  EmbeddedSheetPluginsSymbol,
  FocusDocCommand,
  RenderDocCommand,
  SetDocZoomCommand,
  type DocInputBindingRegistryCapability,
} from '@searsuite/sear-assembly-setup';
import { WebKeyboardRouter } from '@searsuite/sear-browser-adapters';
import { TextInputKind } from '@searsuite/sear-domain-commands';
import {
  DocNodeRegistry,
  DocSelectionType,
  type DocBlockSelection,
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableCellFormatAttribute,
  DocTableNodeType,
  ParagraphNode,
  TableNode,
  TextNode,
  registerParagraphDocNode,
  registerTextDocNode,
  updateInlineTextStyleAttrs,
  type RichDocNode,
  type RichTextInlineStyleRegistry,
} from '@searsuite/sear-domain-doc';
import { createTransaction } from '@searsuite/sear-domain-transaction';
import { Container, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform, type PlatformEventListenerOptions } from '@searsuite/sear-foundation-platform';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { NodePlatform as HeadlessPlatform } from '@searsuite/sear-node-adapters';
import { HeadlessRenderContext } from '@searsuite/sear-render-context';
import { DocRenderEngine, RenderEngine } from '@searsuite/sear-render-engine';
import { SheetCellEditorView, SheetSelectionRenderSemantics, SheetSelectionView, SheetFocusCellView, SetSheetFocusHighlightCommand, ReadSheetFocusHighlightQuery, sheetHeaderHighlightPluginConfig } from '@searsuite/sear-render';
import { SheetCellEditorPlugin } from '@searsuite/sear-plugin-cell-editor';
import {
  EventEngine,
  EventRegistrar,
  HeadlessEventRegistrar,
  ViewExtensionBase,
  type EventWithOffset,
  type EventWithOffsetAndTarget,
} from '@searsuite/sear-render-event-engine';
import {
  HeadlessKeyboardRouter,
  HeadlessPointerCapture,
  HeadlessTextInput,
  PointerCapture,
  type PointerCaptureHandlers,
  TextInput,
  ShortcutPlugin,
} from '@searsuite/sear-render-input';
import {
  SceneGraph,
  RenderNode,
  SheetCornerNode,
  LabelNode,
  FixBoxNode,
  Tree,
  ViewportOverlayNode,
  type Node,
  type NodeProperties,
  type RichTextRenderNodeProperties,
} from '@searsuite/sear-render-node';
import { CellRegion, type CellProperties } from '@searsuite/sear-render-registry';
import { ScrollManager, Scroller, type ScrollManagerState, type ScrollPublisher } from '@searsuite/sear-render-scroll';
import { HitRenderStrategy, IncrementalRenderDecisionReason } from '@searsuite/sear-render-strategy';
import { createDocEditor } from '../src/doc/createDocEditor';
import { DocContentView, DocDebugOverlayView } from '../src/doc/DefaultDocViews';
import { HandleDocBlockGestureCommand, ReadDocBlockDragSourceQuery, ReadDocBlockGestureQuery, DocBlockGesturePhase } from '../src/doc/runtimePlugin/blockInteraction/DocBlockGestureCommands';
import { DocBlockSortView } from '../src/doc/runtimePlugin/blockInteraction/DocBlockSortView';
import { DocCaretState } from '../src/doc/DocCaretState';
import { DocInputAdapterLifecycle } from '../src/doc/DocInputAdapterLifecycle';
import { type DocInteractionRuntime } from '../src/doc/DocInteractionRuntime';
import { DocRenderCoordinator } from '../src/doc/DocRenderCoordinator';
import { DocViewRuntimeCapability } from '../src/doc/DocViewCapabilities';
import {
  DocView,
  DocViewCapability,
  type DocViewRuntimeContext,
  type DocViewSetupContext,
} from '../src/doc/DocViewContracts';
import { DocViewportEnvironment } from '../src/doc/DocViewportEnvironment';
import { DocVirtualLayoutObservation, ReadDocBlockBoundsQuery, ReadDocVirtualLayoutQuery } from '../src/doc/DocViewQueries';

import { CaptureDocSessionStateCommand, DocDocumentObservation, DocInlineStyleObservation, ExportDocStateCommand, UpdateDocDefaultConfigCommand } from '@searsuite/sear-assembly-doc-kernel';
import { DocBlockLayoutDiff, DocPageMap } from '@searsuite/sear-domain-editor';
import { DocRenderLayoutService } from '../src/doc/DocRenderLayoutService';
import {
  ApplyDocViewportScrollCommand,
  DocViewportObservation,
  DocViewportSessionStateDefinition,
  RenderDocViewportCommand,
  ResizeDocViewportCommand,
  ScrollDocViewportToCommand,
} from '../src/doc/DocViewportCommands';
import { DocVirtualLayoutStore } from '../src/doc/DocVirtualLayoutStore';

let container = new Container();

class MeasuredHeadlessRenderContext extends HeadlessRenderContext {
  public override measureText(text: string): {
    width: number;
    height: number;
    fontAscent: number;
    fontDescent: number;
  } {
    return {
      width: text.length,
      height: 10,
      fontAscent: 8,
      fontDescent: 2,
    };
  }
}

let recordedKeyboard: HeadlessKeyboardRouter | null = null;

class RecordingDocKeyboardRouter extends HeadlessKeyboardRouter {
  public constructor() {
    super();
    recordedKeyboard = this;
  }
}

class RecordingDocRenderContext extends MeasuredHeadlessRenderContext {
  public readonly calls: { readonly name: string; readonly args: readonly unknown[] }[] = [];

  public override cloneNode(): RecordingDocRenderContext {
    return new RecordingDocRenderContext();
  }

  public override clearRect(x: number, y: number, width: number, height: number): void {
    this.calls.push({ name: 'clearRect', args: [x, y, width, height] });
  }

  public override strokeRect(x: number, y: number, width: number, height: number): void {
    this.calls.push({ name: 'strokeRect', args: [x, y, width, height] });
  }

  public override rect(x: number, y: number, width: number, height: number): void {
    this.calls.push({ name: 'rect', args: [x, y, width, height] });
  }

  public override moveTo(x: number, y: number): void {
    this.calls.push({ name: 'moveTo', args: [x, y] });
  }

  public override stroke(): void {
    this.calls.push({ name: 'stroke', args: [] });
  }

  public override drawImage(...args: unknown[]): void {
    this.calls.push({ name: 'drawImage', args });
  }

  public override fillText(text: string, x: number, y: number): void {
    this.calls.push({ name: 'fillText', args: [text, x, y] });
  }

  public override setFillStyle(fillStyle: string): void {
    this.calls.push({ name: 'setFillStyle', args: [fillStyle] });
  }

  public override setStrokeStyle(strokeStyle: string): void {
    this.calls.push({ name: 'setStrokeStyle', args: [strokeStyle] });
  }

  public override setFont(font: string): void {
    this.calls.push({ name: 'setFont', args: [font] });
  }

  public override measureText(text: string): {
    width: number;
    height: number;
    fontAscent: number;
    fontDescent: number;
  } {
    this.calls.push({ name: 'measureText', args: [text] });
    return super.measureText(text);
  }
}

class FontAwareRecordingDocRenderContext extends RecordingDocRenderContext {
  #activeFont = '16px sans-serif';

  public override setFont(font: string): void {
    this.#activeFont = font;
    super.setFont(font);
  }

  public override measureText(text: string): {
    width: number;
    height: number;
    fontAscent: number;
    fontDescent: number;
  } {
    this.calls.push({ name: 'measureText', args: [text] });
    const fontSize = readFontSize(this.#activeFont);
    return {
      width: text.length * (fontSize / 10),
      height: fontSize,
      fontAscent: fontSize * 0.8,
      fontDescent: fontSize * 0.2,
    };
  }
}

class EventfulDocRenderContext extends RecordingDocRenderContext {
  public readonly listeners = new Map<string, (event: EventWithOffset) => void>();

  public override addEventListener(type: string, callback: (event: EventWithOffset) => void): () => void {
    this.listeners.set(type, callback);
    return (): void => {
      if (this.listeners.get(type) === callback) this.listeners.delete(type);
    };
  }
}

let capturedDocResize: ((size: { width: number; height: number }) => void) | null = null;

@Injectable()
class ResizableDocPlatform extends HeadlessPlatform {
  public override observeResize(
    _target: unknown,
    callback: (size: { width: number; height: number }) => void,
  ): () => void {
    capturedDocResize = callback;
    return function clearCapturedDocResize(): void {
      capturedDocResize = null;
    };
  }
}

let publishDocScroll: ((state: ScrollManagerState) => void) | null = null;

@Injectable()
class PublishingDocScroller extends Scroller {
  public getPublisher(): ScrollPublisher {
    return function publishDocScrollUpdates(_manager, updateState): () => void {
      publishDocScroll = updateState;
      return function clearPublishDocScroll(): void {
        publishDocScroll = null;
      };
    };
  }
}

@Injectable()
class MouseDownDocEventRegistrar extends EventRegistrar {
  public override registeredEvents = ['mouseDown'];
}

function createRichDocument(...paragraphs: string[]): RichDocNode[] {
  registerSpecTextDocNodes();
  return paragraphs.map((text) =>
    DocNodeRegistry.create({
      type: ParagraphNode.nodeType,
      attrs: {},
      content: [{ type: TextNode.nodeType, attrs: {}, content: [], text }],
    }),
  );
}

function createRichParagraph(...runs: [text: string, textStyle?: Record<string, unknown>][]): RichDocNode[] {
  registerSpecTextDocNodes();
  return [
    DocNodeRegistry.create({
      type: ParagraphNode.nodeType,
      attrs: {},
      content: runs.map(([text, textStyle]) => ({
        type: TextNode.nodeType,
        attrs: textStyle ? { textStyle } : {},
        content: [],
        text,
      })) as never,
    }),
  ];
}

function registerSpecTextDocNodes(): void {
  const registry = new DocNodeRegistry();
  registerParagraphDocNode(registry);
  registerTextDocNode(registry);
}

function readFontSize(font: string): number {
  return Number(font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16);
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function isDocBlockNode(node: Node<RichTextRenderNodeProperties>): boolean {
  return node.properties.renderRole === 'block';
}

function compareDocBlockNodes(
  left: Node<RichTextRenderNodeProperties>,
  right: Node<RichTextRenderNodeProperties>,
): number {
  return (left.properties.blockIndex ?? 0) - (right.properties.blockIndex ?? 0);
}

const PluginEchoCommand = defineDocCommand<{ readonly label: string }>('doc.test.pluginEcho');
const ThirdPartyInsertDocCommand = defineDocCommand<void>('doc.test.thirdPartyInsert');
const FailingThirdPartyInsertDocCommand = defineDocCommand<void>('doc.test.failingThirdPartyInsert');

function createPluginEchoCommand(): {
  readonly id: string;
  execute(): DocCommandResult;
} {
  return {
    id: PluginEchoCommand.id,
    execute(): DocCommandResult {
      return {
        pipeline: new Pipeline(PluginEchoCommand.id),
      };
    },
  };
}


function createDocPointerPlatform(input: EventTarget, offset = { x: 0, y: 0 }): typeof HeadlessPlatform {
  @Injectable()
  class DocPointerPlatform extends HeadlessPlatform {
    public override readViewOffset(): { x: number; y: number } {
      return offset;
    }

    public override addEventListener(
      _target: unknown, type: string, listener: (event: unknown) => void, options?: PlatformEventListenerOptions,
    ): () => void {
      input.addEventListener(type, listener, options);
      return () => input.removeEventListener(type, listener, options);
    }
  }
  return DocPointerPlatform;
}

@Injectable()
class RecordingDocCursorEngine extends CursorEngine {
  public mount = jest.fn();
  public apply = jest.fn();
  public unmount = jest.fn();
}

function createDefaultDocAdapters(registerEnvironment?: (editorContainer: Container) => void) {
  return {
    eventRegistrar: HeadlessEventRegistrar,
    platform: HeadlessPlatform,
    createRenderContext() {
      return new MeasuredHeadlessRenderContext();
    },
    textInput: HeadlessTextInput,
    keyboardRouter: HeadlessKeyboardRouter,
    pointerCapture: HeadlessPointerCapture,
    registerEnvironment(editorContainer: Container) {
      registerEnvironment?.(editorContainer);
      editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
    },
  };
}

function createRecordingDocEditor(input: {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly paragraphs: readonly string[];
  readonly collaboration?: EditorCollaborationChannel;
  readonly contentRect?: Parameters<typeof createDocEditor>[0]['contentRect'];
  readonly document?: RichDocNode[];
  readonly renderContext?: RecordingDocRenderContext;
  readonly platform?: typeof HeadlessPlatform;
  readonly cursorEngine?: Parameters<typeof createDocEditor>[0]['adapters']['cursorEngine'];
  readonly pointerCapture?: Parameters<typeof createDocEditor>[0]['adapters']['pointerCapture'];
  readonly registerEnvironment?: (container: Container) => void;
  readonly plugins?: Parameters<typeof createDocEditor>[0]['plugins'];
  readonly viewExtensions?: Parameters<typeof createDocEditor>[0]['viewExtensions'];
  readonly incrementalRenderPolicyLimits?: Parameters<typeof createDocEditor>[0]['incrementalRenderPolicyLimits'];
}) {
  const renderContext = input.renderContext ?? new RecordingDocRenderContext();
  const editor = createDocEditor({
    viewport: input.viewport,
    ...(input.contentRect ? { contentRect: input.contentRect } : {}),
    documentState: { document: input.document ?? createRichDocument(...input.paragraphs) },
    ...(input.collaboration ? { collaboration: input.collaboration } : {}),
    ...(input.plugins ? { plugins: input.plugins } : {}),
    ...(input.viewExtensions ? { viewExtensions: input.viewExtensions } : {}),
    ...(input.incrementalRenderPolicyLimits
      ? { incrementalRenderPolicyLimits: input.incrementalRenderPolicyLimits }
      : {}),
    adapters: {
      eventRegistrar: HeadlessEventRegistrar,
      platform: input.platform ?? HeadlessPlatform,
      ...(input.cursorEngine ? { cursorEngine: input.cursorEngine } : {}),
      createRenderContext() {
        return renderContext;
      },
      textInput: HeadlessTextInput,
      keyboardRouter: HeadlessKeyboardRouter,
      pointerCapture: input.pointerCapture ?? HeadlessPointerCapture,
      registerEnvironment(editorContainer: Container) {
        input.registerEnvironment?.(editorContainer);
        container = editorContainer;
        editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
      },
    },
  });
  return { editor, renderContext };
}

function setCollapsedDocSelection(commands: DocCommandBus, index: number, offset: number): void {
  commands.run(SetDocSelectionCommand, {
    selection: createDocTextSelectionState({
      anchor: { path: [index, 0], offset },
      head: { path: [index, 0], offset },
    }),
  });
}

describe('createDocEditor', () => {
  it('keeps remote text through keyboard undo and redo and paints the rebased Doc', () => {
    const detach = jest.fn();
    const attach = jest.fn<() => void, Parameters<EditorCollaborationChannel['attachRemoteApplier']>>(() => detach);
    const submit = jest.fn();
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 160 },
      paragraphs: ['abc'],
      collaboration: { registerContributor: jest.fn(), attachRemoteApplier: attach, submitLocal: submit },
    });
    try {
      const keyboard = container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol);
      const input = container.resolve<HeadlessTextInput>(TextInput.symbol);
      setCollapsedDocSelection(editor.commands, 0, 3);
      input.dispatchText({ kind: TextInputKind.Text, text: 'd' });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('abcd');
      const remote = { p: [0, 0, 0], [RichDocOTActionName.StringInsert]: 'X' };
      attach.mock.calls[0]![0]({
        ownerId: 'doc.input',
        operations: [remote],
        serverRevision: 1,
      });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xabcd');
      expect(submit).toHaveBeenCalledTimes(1);
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xabc');
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xabcd');
      expect(submit).toHaveBeenCalledTimes(3);
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.some((call) => call.name === 'fillText' && call.args[0] === 'Xabcd')).toBe(true);
    } finally {
      editor.destroy();
    }
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it('commits document edits synchronously and paints all requests in one scheduled frame', () => {
    const { editor, renderContext } = createRecordingDocEditor({ viewport: { width: 320, height: 160 }, paragraphs: ['abc'] });
    const platform = container.resolve<Platform>(Platform.symbol);
    const frames: ((time: number) => void)[] = [];
    const schedule = jest.spyOn(platform, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return 1000 + frames.length;
    });
    const paint = jest.spyOn(container.resolve<DocRenderEngine>(DocRenderEngine.symbol), 'render');
    try {
      setCollapsedDocSelection(editor.commands, 0, 3);
      editor.commands.run(InsertDocTextCommand, { text: 'd' });
      editor.commands.run(InsertDocTextCommand, { text: 'e' });
      editor.commands.run(RenderDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0]).toMatchObject({ text: 'abcde' });
      expect(frames).toHaveLength(1);
      expect(paint).not.toHaveBeenCalled();
      frames[0](0);
      expect(paint).toHaveBeenCalledTimes(1);
      expect(renderContext.calls.some((call) => call.name === 'fillText' && call.args[0] === 'abcde')).toBe(true);
    } finally {
      schedule.mockRestore();
      paint.mockRestore();
      editor.destroy();
    }
  });
  it('materializes only nearby blocks in a large document and reuses their layouts on redraw', () => {
    const paragraphs = Array.from({ length: 2_000 }, (_, index) => `Paragraph ${index}`);
    const { editor } = createRecordingDocEditor({ viewport: { width: 320, height: 160 }, paragraphs });
    try {
      const first = editor.queries.run(ReadDocVirtualLayoutQuery, undefined)!;
      expect(first.totalBlocks).toBe(2_000);
      expect(first.materializedBlocks).toBeLessThan(100);
      editor.commands.run(RenderDocCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      const redraw = editor.queries.run(ReadDocVirtualLayoutQuery, undefined)!;
      expect(redraw.cacheMisses).toBe(0);
      expect(redraw.cacheHits).toBeGreaterThan(0);
    } finally {
      editor.destroy();
    }
  });

  it('lays out native table cells, wraps rich text, paints borders and keeps following paragraphs below the table', () => {
    const table = DocNodeRegistry.create({
      id: 'native-table',
      type: 'table',
      attrs: { rows: 2, columns: 2 },
      content: [
        ['long text '.repeat(12), 'B'],
        ['C', 'D'],
      ].map((row, rowIndex) => ({
        type: rowIndex === 0 ? 'tableHeader' : 'tableRow',
        content: row.map((text) => ({
          type: 'tableCell',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text }],
            },
          ],
        })),
      })),
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 160, height: 500 },
      paragraphs: [],
      document: [createRichDocument('BEFORE')[0], table, createRichDocument('AFTER')[0]],
    });
    try {
      expect(editor.commands.has(ReplaceDocTableCellContentsCommand)).toBe(false);
      const before = editor.queries.run(ReadDocDocumentQuery, undefined);
      const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
      const read = () => core.getDocRenderLayoutState()!;
      const block = read().layoutCache.getBlockByIndex(1)!;
      expect(block.boxes).toHaveLength(4);
      expect(block.boxes![0].width).toBe(80);
      expect(block.boxes![0].height).toBeGreaterThan(block.boxes![2].height);
      expect(read().layoutCache.getBlockByIndex(2)!.rect.y).toBeGreaterThanOrEqual(block.rect.y + block.rect.height);
      expect(read().layoutCache.snapshot.lines.some((line) => line.textNodePath.join('.') === '1.0.0.0.0')).toBe(true);
      expect(renderContext.calls.some((call) => call.name === 'fillText' && call.args[0] === 'B')).toBe(true);
      expect(block.boxes!.map((box) => box.borderEdges)).toEqual([
        { left: true, top: true },
        { left: false, top: true },
        { left: true, top: false },
        { left: false, top: false },
      ]);
      expect(renderContext.calls.some((call) => call.name === 'setFillStyle' && call.args[0] === '#d3d5da')).toBe(true);
      const navigation = read().layoutCache.snapshot;
      expect(navigation.blocks!.find((item) => item === block)).toBe(block);
      expect(block.boxes![0].contentPath).toEqual([1, 0, 0]);
      const left = navigation.lines.find((line) => line.textNodePath.join('.') === '1.1.0.0.0')!;
      const right = navigation.lines.find((line) => line.textNodePath.join('.') === '1.0.1.0.0')!;
      // Blank space after text and below a short cell stays inside that cell.
      expect(core.resolveCursorFromPoint(75, left.y, navigation)).toEqual({ path: [1, 1, 0, 0, 0], offset: 1 });
      expect(core.resolveCursorFromPoint(155, right.y + 20, navigation)).toEqual({ path: [1, 0, 1, 0, 0], offset: 1 });
      const narrowHeight = block.rect.height;
      editor.commands.run(ResizeDocViewportCommand, { width: 320, height: 500 });
      const wider = read().layoutCache.getBlockByIndex(1)!;
      expect(wider.boxes![0].width).toBe(160);
      expect(wider.rect.height).toBeLessThan(narrowHeight);
      const wideSnapshot = read().layoutCache.snapshot;
      const wideLeft = wideSnapshot.lines.find((line) => line.textNodePath.join('.') === '1.1.0.0.0')!;
      const cursor = core.resolveCursorFromPoint(155, wideLeft.y, wideSnapshot);
      expect(cursor).toEqual({ path: [1, 1, 0, 0, 0], offset: 1 });
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: cursor, head: cursor }) });
      editor.commands.run(InsertDocTextCommand, { text: 'X' });
      expect(
        editor.queries.run(ReadDocDocumentQuery, undefined).document[1].content[1].content[0].content[0].content[0],
      ).toMatchObject({ text: 'CX' });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      const colored = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      colored[1].content[0].content[1].content[0].content[0].attrs = { textStyle: { color: '#ff0000' } };
      editor.commands.run(LoadDocumentCommand, { document: colored });
      expect(
        read().layoutCache.snapshot.lines.find((line) => line.textNodePath.join('.') === '1.0.1.0.0')!.chars[0].style,
      ).toMatchObject({ color: '#ff0000' });
      expect(read().layoutCache.getBlockByIndex(1)!.boxes).toHaveLength(4);
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.some((call) => call.name === 'setFillStyle' && call.args[0] === '#ff0000')).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it('shares one Doc cursor with an independent presentation plugin and releases its pointer subscription', () => {
    const input = new EventTarget();
    const disposed = jest.fn();
    @Injectable()
    class BadgePlugin extends PresentationPlugin {
      public static readonly symbol = Symbol('BadgePlugin');
      public constructor(@Inject(CursorPlugin.symbol) private readonly cursor: CursorPlugin) {
        super(new PluginKey('BadgePlugin'));
      }

      protected onInitialize(): () => void {
        const release = this.cursor.register({
          key: this.key.key, priority: 20, token: CursorToken.Pointer,
          test: ({ x, y }) => x === 7 && y === 9,
        });
        return () => { release(); disposed(); };
      }
    }

    const editor = createDocEditor({
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        ...createDefaultDocAdapters((value) => { container = value; }),
        platform: createDocPointerPlatform(input, { x: 57, y: 91 }),
        cursorEngine: RecordingDocCursorEngine,
      },
      presentationPlugins: [BadgePlugin],
    });
    const output = container.resolve<RecordingDocCursorEngine>(CursorEngine.symbol);
    const cursor = container.resolve<CursorPlugin>(CursorPlugin.symbol);
    const pointer = container.resolve<PointerPlugin>(PointerPlugin.symbol);
    const move = (clientX: number) => input.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY: 100 }));
    try {
      expect(output.mount).toHaveBeenCalledTimes(1);
      move(64);
      expect(pointer.position).toEqual({ x: 7, y: 9 });
      expect(output.apply).toHaveBeenLastCalledWith(CursorToken.Pointer);
      move(65);
      expect(output.apply).toHaveBeenLastCalledWith(CursorToken.Text);
      input.dispatchEvent(new MouseEvent('mouseleave'));
      expect(pointer.position).toBeUndefined();
      expect(output.apply).toHaveBeenLastCalledWith(CursorToken.Default);
      expect(() => cursor.register({
        key: 'outside', priority: 10, token: CursorToken.Cell, test: () => true,
      })).toThrow('editor.commands.run');
      move(64);
    } finally {
      editor.destroy();
    }
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(output.unmount).toHaveBeenCalledTimes(1);
    output.apply.mockClear();
    move(65);
    expect(output.apply).not.toHaveBeenCalled();
  });

  it.each([false, true])('uses persisted native table sizes with merged cells enabled=%s', (merged) => {
    const input = new EventTarget();
    let captured: PointerCaptureHandlers | undefined;
    @Injectable()
    class NativeTablePointerCapture extends PointerCapture {
      public start(handlers: PointerCaptureHandlers): () => void {
        captured = handlers;
        return () => { if (captured === handlers) captured = undefined; };
      }
      public stop(): void { captured = undefined; }
    }
    const cell = (text: string, attrs?: Record<string, unknown>) => ({
      type: DocTableNodeType.Cell,
      ...(attrs ? { attrs } : {}),
      content: [{ type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType, text }] }],
    });
    const rows = merged ? [
      [cell('A', { [DocTableCellAttribute.RowSpan]: 2, [DocTableCellAttribute.ColumnSpan]: 2 }), cell('B')],
      [cell('C')],
      [cell('D', { [DocTableCellAttribute.ColumnSpan]: 2 }), cell('E')],
    ] : [
      [cell('A'), cell('B'), cell('C')],
      [cell('D'), cell('E'), cell('F')],
      [cell('G'), cell('H'), cell('I', { [DocTableCellAttribute.BackgroundColor]: '#aaddff' })],
    ];
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      attrs: {
        [DocTableAttribute.RowHeights]: { shape: [1, 3], defaultValue: 32, data: [40, 48], indices: [0, 2], indptr: [1, 2] },
        [DocTableAttribute.ColumnWidths]: { shape: [1, 3], defaultValue: 120, data: [80, 200], indices: [0, 2], indptr: [1, 2] },
      },
      content: rows.map((content) => ({ type: DocTableNodeType.Row, content })),
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 250, height: 550 },
      paragraphs: [],
      document: [table, createRichDocument('AFTER')[0]],
      renderContext: new FontAwareRecordingDocRenderContext(),
      platform: createDocPointerPlatform(input),
      pointerCapture: NativeTablePointerCapture,
      cursorEngine: RecordingDocCursorEngine,
      viewExtensions: [DocZoomView],
    });
    try {
      const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
      const readLayout = () => core.getDocRenderLayoutState()!;
      const readBlock = () => readLayout().layoutCache.getBlockByIndex(0)!;
      const first = readBlock();
      const before = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(first.rect).toMatchObject({ width: 250, height: 180 });
      expect(first.horizontalViewport).toEqual({ width: 250, contentWidth: 400, contentHeight: 144, offsetX: 0 });
      const boxAt = (row: number, column: number) => readBlock().boxes!.find(
        (box) => box.contentPath?.join('.') === `0.${row}.${column}`,
      );
      expect(boxAt(0, 0)).toMatchObject({ x: 0, y: 24, width: merged ? 200 : 120, height: merged ? 72 : 32 });
      expect(boxAt(0, 1)).toMatchObject({ x: merged ? 200 : 120, y: 24, width: merged ? 200 : 80, height: 32 });
      expect(boxAt(2, merged ? 1 : 2)).toMatchObject({ x: 200, y: 96, width: 200, height: 48 });
      expect(readLayout().layoutCache.getBlockByIndex(1)!.rect.y).toBeGreaterThanOrEqual(180);
      expect(readLayout().documentRect.width).toBe(250);
      editor.commands.run(SetDocZoomCommand, 2);
      expect(readBlock().horizontalViewport).toMatchObject({ width: 125, contentWidth: 400, contentHeight: 144 });
      expect(readLayout().documentRect.width).toBe(125);
      expect(boxAt(2, merged ? 1 : 2)?.width).toBe(200);
      editor.commands.run(SetDocZoomCommand, 0.5);
      expect(readBlock().rect).toMatchObject({ width: 400, height: 192 });
      expect(readBlock().horizontalViewport).toBeUndefined();
      editor.commands.run(SetDocZoomCommand, 1);
      expect(readBlock().rect).toEqual(first.rect);
      expect(core.resolveCursorFromPoint(245, 139, readLayout().layoutCache.snapshot))
        .toEqual({ path: [0, 2, merged ? 1 : 2, 0, 0], offset: 1 });
      const wheel = new WheelEvent('wheel', { clientX: 140, clientY: 35, deltaX: 150, cancelable: true });
      input.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(true);
      expect(readBlock().horizontalViewport?.offsetX).toBe(150);
      expect(boxAt(2, merged ? 1 : 2)).toMatchObject({ x: 50, width: 200 });
      expect(core.resolveCursorFromPoint(245, 139, readLayout().layoutCache.snapshot))
        .toEqual({ path: [0, 2, merged ? 1 : 2, 0, 0], offset: 1 });
      expect(editor.observations.getSnapshot(DocViewportObservation)).toEqual({ x: 0, y: 0 });
      const lastCell = { path: [0, 2, merged ? 1 : 2, 0, 0], offset: 1 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: { path: [0, 0, 0, 0, 0], offset: 0 }, head: lastCell }) });
      const rects = container.resolve<DocCursorManager>(DocCursorManager.symbol).getSelectionRects();
      expect(rects.length).toBeGreaterThan(0);
      expect(rects.every((rect) => rect.x >= 0 && rect.x + rect.width <= 250)).toBe(true);
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: lastCell, head: lastCell }) });
      editor.commands.run(ResizeDocViewportCommand, { width: 150, height: 550 });
      const firstCell = { path: [0, 0, 0, 0, 0], offset: 0 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: firstCell, head: firstCell }) });
      expect(readBlock().horizontalViewport?.offsetX).toBe(0);
      const onTab = (shiftKey: boolean) => container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol).dispatch({ key: 'Tab', shiftKey });
      const primarySelection = () => getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined));
      expect(onTab?.(false)).toBe(true);
      const nextCell = { path: [0, 0, 1, 0, 0], offset: 0 };
      expect(primarySelection()).toMatchObject({ type: DocSelectionType.Text, anchor: nextCell, head: nextCell });
      if (merged) expect(readBlock().horizontalViewport?.offsetX).toBeGreaterThan(0);
      expect(onTab?.(true)).toBe(true);
      expect(primarySelection()).toMatchObject({ type: DocSelectionType.Text, anchor: firstCell, head: firstCell });
      const paragraph = { path: [1, 0], offset: 0 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: paragraph, head: paragraph }) });
      expect(onTab?.(false)).toBe(false);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: lastCell, head: lastCell }) });
      expect(readBlock().horizontalViewport?.offsetX).toBeGreaterThan(0);
      expect(container.resolve<DocCursorManager>(DocCursorManager.symbol).getCursor()?.x).toBeLessThanOrEqual(150);

      editor.commands.run(ResizeDocViewportCommand, { width: 600, height: 550 });
      const wide = readBlock();
      expect(wide.rect).toMatchObject({ width: 400, height: 168 });
      expect(wide.boxes).toEqual(first.boxes);
      const cursor = core.resolveCursorFromPoint(390, 139, readLayout().layoutCache.snapshot);
      expect(cursor).toEqual({ path: [0, 2, merged ? 1 : 2, 0, 0], offset: 1 });
      const textCaret = container.resolve<DocCursorManager>(DocCursorManager.symbol);
      const originalCaretY = textCaret.getCursor()!.y;
      const originalSelection = editor.queries.run(ReadDocSelectionQuery, undefined);
      editor.commands.run(FormatDocTableCellsCommand, {
        attribute: DocTableCellFormatAttribute.Fill, fill: '#ffeecc',
      });
      editor.commands.run(FormatDocTableCellsCommand, {
        attribute: DocTableCellFormatAttribute.Border, preset: SheetBorderPreset.Outside,
        stroke: { color: '#bb2244', style: SheetBorderLineStyle.Dotted },
      });
      editor.commands.run(FormatDocTableCellsCommand, {
        attribute: DocTableCellFormatAttribute.VerticalAlignment, alignment: SheetVerticalAlignment.Bottom,
      });
      const styled = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(originalSelection);
      expect(textCaret.getCursor()!.y).toBeGreaterThan(originalCaretY);
      expect(boxAt(2, merged ? 1 : 2)?.backgroundColor).toBe('#ffeecc');
      expect(readBlock().boxes?.filter(({ borderStroke }) => borderStroke).map(({ borderStroke }) => borderStroke))
        .toEqual(Array(4).fill({ color: '#bb2244', width: 1, dash: [1, 2] }));
      editor.commands.run(UndoDocCommand, undefined);
      expect(textCaret.getCursor()!.y).toBe(originalCaretY);
      editor.commands.run(RedoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(styled);
      for (let index = 0; index < 3; index++) editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      if (!merged) {
        expect(boxAt(2, 2)?.backgroundColor).toBe('#aaddff');
        editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.Fill, fill: null });
        expect(boxAt(2, 2)?.backgroundColor).toBeUndefined();
        editor.commands.run(UndoDocCommand, undefined);
        expect(boxAt(2, 2)?.backgroundColor).toBe('#aaddff');
      }

      // Oversized rich text can grow its row while the requested dimensions remain persisted.
      const anchor = { path: [0, 2, merged ? 1 : 2, 0, 0], offset: 1 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor, head: anchor }) });
      editor.commands.run(InsertDocTextCommand, { text: ' wrapped content'.repeat(30) });
      expect(readBlock().rect.height).toBeGreaterThan(168);
      expect(readBlock().rect.width).toBe(400);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].attrs).toEqual(before.document[0].attrs);
      const wideHeight = readBlock().rect.height;
      editor.commands.run(ResizeDocViewportCommand, { width: 250, height: 550 });
      expect(readBlock().rect.width).toBe(250);
      expect(readBlock().rect.height).toBe(wideHeight + 12);
      editor.commands.run(UndoDocCommand, undefined);
      expect(readBlock().rect).toEqual(first.rect);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      // Reveal the first column before testing hover chrome. Row selection expands across merged anchors.
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: firstCell, head: firstCell }) });
      expect(readBlock().horizontalViewport?.offsetX).toBe(0);
      const pointerCursor = container.resolve<RecordingDocCursorEngine>(CursorEngine.symbol);
      const hover = (clientX: number, clientY: number, token: CursorToken): void => {
        input.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }));
        expect(pointerCursor.apply).toHaveBeenLastCalledWith(token);
      };
      const paintStart = renderContext.calls.length;
      hover(40, 35, CursorToken.Text);
      editor.commands.run(RenderDocViewportCommand, undefined);
      const headerPaint = renderContext.calls.slice(paintStart);
      const stage = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const chrome = stage.getNodeByNodeKey(`native-table-chrome:${readBlock().id}`) as ViewportOverlayNode;
      expect(chrome).toBeInstanceOf(ViewportOverlayNode);
      expect(chrome.layers[0].clip).toBeDefined();
      expect(chrome.layers[1].clip).toBeDefined();
      const visuals = chrome.layers.flatMap((layer) => layer.nodes);
      expect(visuals).toContainEqual(expect.any(SheetCornerNode));
      expect(visuals).toContainEqual(expect.any(LabelNode));
      expect(visuals.every((visual) => visual instanceof RenderNode)).toBe(true);
      // Header strips end at the same logical boundaries as the body grid.
      expect(headerPaint).toContainEqual({ name: 'rect', args: [119, 0, 1, 24] });
      expect(headerPaint).toContainEqual({ name: 'rect', args: [0, 55, 6, 1] });
      expect(headerPaint).not.toContainEqual({ name: 'strokeRect', args: [0, 0, 120, 24] });
      hover(3, 35, CursorToken.RowSelect);
      input.dispatchEvent(new MouseEvent('mousedown', { clientX: 3, clientY: 35, cancelable: true }));
      captured?.onRelease({ view: { x: 3, y: 35 } });
      expect((() => {
        const item = getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined));
        if (!item || !isDocTableSelection(item)) return null;
        const table = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[item.tablePath[0]];
        const range = resolveDocTableSelectionRange(item, table)!;
        return { mode: item.mode, start: range.getPoint(0), end: range.getPoint(1) };
      })()).toMatchObject({
        mode: DocTableSelectionMode.Rows, start: [0, 0], end: [merged ? 1 : 0, 2],
      });
      // A second gesture on the selected row header moves the complete logical extent.
      const lastRow = merged ? 1 : 0;
      const beginMove = () => input.dispatchEvent(new MouseEvent('mousedown', { clientX: 3, clientY: 35, cancelable: true }));
      const moveEnd = { view: { x: 3, y: 144 } };
      hover(3, 35, CursorToken.Grab);
      beginMove();
      captured?.onMove?.(moveEnd);
      expect(pointerCursor.apply).toHaveBeenLastCalledWith(CursorToken.Grabbing);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      const escape = () => container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol).dispatch({ key: 'Escape' });
      expect(escape?.()).toBe(true);
      expect(pointerCursor.apply).toHaveBeenLastCalledWith(CursorToken.Grab);
      expect(getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined))).toMatchObject({ mode: DocTableSelectionMode.Rows });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      beginMove();
      expect(captured).toBeDefined();
      captured?.onMove?.(moveEnd);
      captured?.onRelease?.(moveEnd);
      const moved = editor.queries.run(ReadDocDocumentQuery, undefined);
      const sourceRows = before.document[0].content;
      expect(moved.document[0].content).toEqual([...sourceRows.slice(lastRow + 1), ...sourceRows.slice(0, lastRow + 1)]);
      const movedSelection = getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined));
      expect(movedSelection).toMatchObject({ mode: DocTableSelectionMode.Rows, anchor: { row: 2 - lastRow }, head: { row: 2 } });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      editor.commands.run(RedoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(moved);
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      // Drag a column header edge, then verify the Doc-owned attributes and undo.
      hover(120, 10, CursorToken.ColumnResize);
      input.dispatchEvent(new MouseEvent('mousedown', { clientX: 120, clientY: 10, cancelable: true }));
      hover(40, 35, CursorToken.ColumnResize);
      captured?.onMove?.({ view: { x: 155, y: 10 } });
      captured?.onRelease({ view: { x: 155, y: 10 } });
      expect(pointerCursor.apply).toHaveBeenLastCalledWith(CursorToken.Text);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].attrs[DocTableAttribute.ColumnWidths])
        .toMatchObject({ data: [155, 80, 200], indptr: [0, 1, 2] });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      // Resize a row directly via the native row boundary.
      input.dispatchEvent(new MouseEvent('mousedown', { clientX: 50, clientY: 56, cancelable: true }));
      captured?.onMove?.({ view: { x: 50, y: 76 } });
      captured?.onRelease({ view: { x: 50, y: 76 } });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].attrs[DocTableAttribute.RowHeights])
        .toMatchObject({ data: merged ? [52, 52, 48] : [52, 40, 48], indptr: [0, 1, 2] });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      input.dispatchEvent(new MouseEvent('mousedown', { clientX: 60, clientY: 35, cancelable: true }));
      expect((() => {
        const item = getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined));
        if (!item || !isDocTableSelection(item)) return null;
        const table = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[item.tablePath[0]];
        const range = resolveDocTableSelectionRange(item, table)!;
        return { mode: item.mode, start: range.getPoint(0), end: range.getPoint(1) };
      })()).toBeNull();
      input.dispatchEvent(new MouseEvent('mouseup', { clientX: 60, clientY: 35 }));

      const pointer = (type: string, x: number, y: number, init: MouseEventInit = {}) =>
        input.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, cancelable: true, ...init }));
      const readSelection = () => (() => {
        const item = editor.queries.run(ReadDocSelectionQuery, undefined).selections.find(isDocTableSelection);
        if (!item || !isDocTableSelection(item)) return null;
        const table = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[item.tablePath[0]];
        const range = resolveDocTableSelectionRange(item, table)!;
        return { mode: item.mode, start: range.getPoint(0), end: range.getPoint(1) };
      })();
      const textStart = { path: [0, 0, 0, 0, 0], offset: 0 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: textStart, head: textStart }) });
      // A drag inside the same source cell stays a text selection, even across a merged logical boundary.
      pointer('mousedown', 6.5, 40);
      pointer('mousemove', merged ? 150 : 45, 40);
      pointer('mouseup', merged ? 150 : 45, 40);
      expect(readSelection()).toBeNull();
      const textSelection = getPrimaryDocTextRange(editor.queries.run(ReadDocSelectionQuery, undefined))!;
      expect(textSelection.anchor).not.toEqual(textSelection.head);
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: textStart, head: textStart }) });

      // An ordinary drag enters cell selection when it first crosses a source-cell boundary.
      pointer('mousedown', 30, 40);
      pointer('mousemove', 220, 65);
      expect(readSelection()).toMatchObject({ mode: DocTableSelectionMode.Cells, start: [0, 0], end: [1, 2] });
      pointer('mousemove', 30, 40);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: merged ? [1, 1] : [0, 0] });
      pointer('mousemove', 220, 65);
      pointer('mouseup', 220, 65);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [1, 2] });
      pointer('mousemove', 30, 40);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [1, 2] });
      expect(onTab?.(false)).toBe(true);
      expect(primarySelection()).toMatchObject({ activeCell: { row: 0, column: 0 } });
      expect(onTab?.(true)).toBe(true);
      expect(primarySelection()).toMatchObject({ activeCell: { row: 1, column: 2 } });
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [1, 2] });
      expect(readBlock().horizontalViewport?.offsetX).toBe(150);
      expect(onTab?.(false)).toBe(true);
      expect(readBlock().horizontalViewport?.offsetX).toBe(0);

      // Moving across the table boundary creates one group containing table and document text.
      pointer('mousedown', 30, 40);
      pointer('mousemove', 220, 65);
      const paragraphY = readLayout().layoutCache.getBlockByIndex(1)!.rect.y + 12;
      pointer('mousemove', 60, paragraphY);
      pointer('mouseup', 60, paragraphY);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [2, 2] });
      expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections.map((item) => item.type)).toEqual(['table', 'text']);
      // Reversing direction produces the same coverage.
      pointer('mousedown', 60, paragraphY);
      pointer('mousemove', 30, 40);
      pointer('mouseup', 30, 40);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [2, 2] });
      expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections.map((item) => item.type)).toEqual(['text', 'table']);

      // Return to text editing, then use Shift-click from the text anchor to select cells.
      pointer('mousedown', 30, 40);
      pointer('mouseup', 30, 40);
      expect(readSelection()).toBeNull();
      pointer('mousedown', 220, 65, { shiftKey: true });
      pointer('mouseup', 220, 65);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: [1, 2] });

      // ProseMirror's triple-click selects the entire source cell.
      pointer('mousedown', 30, 40, { detail: 3 });
      pointer('mouseup', 30, 40);
      expect(readSelection()).toMatchObject({ start: [0, 0], end: merged ? [1, 1] : [0, 0] });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it('paints native hover headers with the same Sheet palette, font and triangular corner marker', () => {
    const input = new EventTarget();
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      content: [{
        type: DocTableNodeType.Row,
        content: [{ type: DocTableNodeType.Cell, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }],
      }],
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 200 },
      contentRect: () => ({ x: 60, y: 0, width: 260, height: 200 }),
      paragraphs: [],
      document: [table],
      platform: createDocPointerPlatform(input),
    });
    try {
      const start = renderContext.calls.length;
      input.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 40 }));
      editor.commands.run(RenderDocViewportCommand, undefined);
      const calls = renderContext.calls.slice(start);
      expect(calls).toContainEqual({ name: 'rect', args: [10, 0, 50, 24] });
      expect(calls).toContainEqual({ name: 'setFillStyle', args: ['rgba(250, 251, 251, 1)'] });
      expect(calls).toContainEqual({ name: 'setFillStyle', args: ['rgba(220, 221, 229, 1)'] });
      expect(calls).toContainEqual({ name: 'setFillStyle', args: ['#000000'] });
      expect(calls).toContainEqual({ name: 'setFont', args: ['10px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'] });
      expect(calls).toContainEqual({ name: 'moveTo', args: [56, 8] });
      expect(calls).toContainEqual({ name: 'setFillStyle', args: ['#9ca3af'] });
      expect(calls.some((call) => call.name === 'fillText' && call.args[0] === '▪')).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it('lays out merged table anchors across rows and columns and hits their source cells', () => {
    const longText = 'wrapped text '.repeat(140);
    const cell = (text: string, attrs?: Record<string, unknown>) => ({
      type: DocTableNodeType.Cell,
      ...(attrs ? { attrs } : {}),
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      content: [
        {
          type: DocTableNodeType.HeaderRow,
          content: [
            cell(longText, {
              [DocTableCellAttribute.RowSpan]: 3,
              [DocTableCellAttribute.ColumnSpan]: 2,
              backgroundColor: '#e0f3fe',
            }),
            cell('B', { [DocTableCellAttribute.RowSpan]: 2 }),
          ],
        },
        { type: DocTableNodeType.Row, content: [] },
        { type: DocTableNodeType.Row, content: [cell('C')] },
        {
          type: DocTableNodeType.Row,
          content: [cell('D', { [DocTableCellAttribute.ColumnSpan]: 2 }), cell('E')],
        },
      ],
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 300, height: 550 },
      paragraphs: [],
      document: [table, createRichDocument('AFTER')[0]],
    });
    try {
      const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
      const layout = core.getDocRenderLayoutState()!.layoutCache;
      const block = layout.getBlockByIndex(0)!;
      const boxes = block.boxes!;
      expect(boxes).toHaveLength(5);
      const [anchor, right, shifted, wide, last] = boxes;
      expect(anchor).toMatchObject({
        contentPath: [0, 0, 0],
        x: 0,
        y: 24,
        width: 200,
        backgroundColor: '#e0f3fe',
        borderEdges: { left: true, top: true },
      });
      expect(anchor.height).toBeGreaterThan(96);
      expect(right).toMatchObject({ contentPath: [0, 0, 1], x: 200, y: 24, width: 100, height: 64 });
      expect(shifted).toMatchObject({
        contentPath: [0, 2, 0],
        x: 200,
        y: right.y + right.height,
        height: anchor.height - right.height,
        borderEdges: { left: false, top: false },
      });
      expect(wide).toMatchObject({ contentPath: [0, 3, 0], x: 0, y: anchor.y + anchor.height, width: 200 });
      expect(last).toMatchObject({ contentPath: [0, 3, 1], x: 200, y: wide.y, width: 100 });
      expect(layout.getBlockByIndex(1)!.rect.y).toBeGreaterThanOrEqual(block.rect.y + wide.y + wide.height);
      expect(renderContext.calls.some((call) => call.name === 'setFillStyle' && call.args[0] === '#e0f3fe')).toBe(true);

      const before = editor.queries.run(ReadDocDocumentQuery, undefined);
      const cursor = core.resolveCursorFromPoint(185, block.rect.y + anchor.y + anchor.height - 2, layout.snapshot);
      expect(cursor).toEqual({ path: [0, 0, 0, 0, 0], offset: longText.length });
      expect(core.resolveCursorFromPoint(290, block.rect.y + shifted.y + 20, layout.snapshot)).toEqual({
        path: [0, 2, 0, 0, 0],
        offset: 1,
      });
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: cursor, head: cursor }) });
      editor.commands.run(InsertDocTextCommand, { text: 'X' });
      expect(
        editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].content[0].content[0].content[0],
      ).toMatchObject({ text: `${longText}X` });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it('mounts additional Sheet business and view contributions through DI and the shared client', () => {
    const input = new EventTarget();
    let captured: PointerCaptureHandlers | undefined;
    @Injectable()
    class TablePointerCapture extends PointerCapture {
      public start(handlers: PointerCaptureHandlers): () => void {
        captured = handlers;
        return () => { if (captured === handlers) captured = undefined; };
      }
      public stop(): void { captured = undefined; }
    }
    const events: string[] = [];
    const pressed = jest.fn();
    const capturedMove = jest.fn();
    const capturedRelease = jest.fn();
    const destroyed = jest.fn();
    const command = defineSheetCommand<void>('test.embeddedView.press');
    const readPressed = defineSheetQuery<void, boolean>('test.embeddedView.readPressed');
    class ProbePlugin extends Plugin<boolean> {
      public static readonly symbol = Symbol('ProbePlugin');
      public constructor() { super({ key: new PluginKey('ProbePlugin'), state: false }); }
      public registerState() { return { key: this.key, state: this.getState() }; }
      public apply(): boolean { return true; }
      public registerCommands(commands: SheetCommandBus): void {
        commands.register(command, () => new TransactionPipelineCommand(command.id, createTransaction(this.key)));
      }
      public registerQueries(queries: SheetQueryRegistry): void {
        queries.register(readPressed, () => this.getState());
      }
    }
    @Injectable()
    class ProbeView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
      public static readonly symbol = Symbol('ProbeView');
      public constructor(
        @Inject(SheetCommandBus.symbol) private readonly commands: SheetCommandBus,
        @Inject(SheetQueryRegistry.symbol) private readonly queries: SheetQueryRegistry,
        @Inject(DragPlugin.symbol) private readonly drag: DragPlugin,
      ) { super(new PluginKey('ProbeView')); }
      public initializeView(): void { events.push('initialize'); }
      public onMouseEnter(): void { events.push('enter'); }
      public onMouseMove(_core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): void {
        events.push(`move:${event.target?.properties.region}`);
      }
      public onMouseDown(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): boolean {
        expect(event.target?.properties).toMatchObject({ region: CellRegion.ColumnHeader, startColIndex: 0 });
        this.commands.run(command, undefined);
        pressed();
        this.drag.start({ owner: this.key.key, onMove: capturedMove, onRelease: capturedRelease, onCancel() {} });
        core.requestRender(this);
        return false;
      }
      public onMouseUp(): void { events.push('up'); }
      public onClick(): void { events.push('click'); }
      public onDblClick(): void { events.push('doubleClick'); }
      public onMouseLeave(): void { events.push('leave'); }
      public render(): Node<CellProperties>[] {
        return this.queries.run(readPressed, undefined) ? [new FixBoxNode<CellProperties>({ x: 17, y: 18, width: 7, height: 8 }, { fill: '#ff0000', skipHit: true })] : [];
      }
      public destroyView(): void { this.drag.cancel(); destroyed(); }
    }
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      content: [{ type: DocTableNodeType.Row, content: ['A', 'B'].map((text) => ({ type: DocTableNodeType.Cell, content: [{ type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType, text }] }] })) }],
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 300, height: 200 },
      paragraphs: [],
      document: [createRichDocument('BEFORE')[0], table, createRichDocument('AFTER')[0]],
      plugins: [DocTableSheetAdapterPlugin],
      viewExtensions: [DocSheetTableView],
      platform: createDocPointerPlatform(input),
      pointerCapture: TablePointerCapture,
      registerEnvironment: (di) => {
        di.registerInstance(EmbeddedSheetViewExtensionsSymbol, [...DefaultEmbeddedSheetViews, SheetFocusCellView, ProbeView]);
        di.registerInstance(EmbeddedSheetPluginsSymbol, [...DefaultEmbeddedSheetPlugins, { symbol: ProbePlugin.symbol, create: () => new ProbePlugin() }]);
      },
    });
    try {
      const layout = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()!;
      const block = layout.layoutCache.getBlockByIndex(1)!;
      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const node = scene.getNodeByNodeKey(block.id) as DocSheetTableBlockNode;
      const sheet = node.adapter.getView();
      const beforeProjection = renderContext.calls.length;
      const contentLayers = sheet.renderContent({ x: 0, y: 0, width: node.width, height: node.height });
      expect(contentLayers[0].nodes.length).toBeGreaterThan(0);
      expect(contentLayers[0].nodes.every((item) => item instanceof RenderNode)).toBe(true);
      expect(renderContext.calls.slice(beforeProjection).some(({ name }) => ['clip', 'fill', 'stroke', 'fillText'].includes(name))).toBe(false);
      const committed = jest.fn();
      const disposeCommit = sheet.observations.subscribe(SheetCommitObservation, committed);
      expect(sheet.queries.run(readPressed, undefined)).toBe(false);
      expect(sheet.queries.run(ReadSheetFocusHighlightQuery, undefined)).toBe(false);
      sheet.commands.run(SetSheetFocusHighlightCommand, true);
      expect(sheet.queries.run(ReadSheetFocusHighlightQuery, undefined)).toBe(true);
      sheet.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
      const paintStart = renderContext.calls.length;
      editor.commands.run(RenderDocCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.slice(paintStart)).toContainEqual({ name: 'setFillStyle', args: ['#F1F3F5'] });
      const before = editor.queries.run(ReadDocDocumentQuery, undefined);
      const docSelection = editor.queries.run(ReadDocSelectionQuery, undefined);
      const pointer = (name: string, x: number, y: number) => {
        const event = new MouseEvent(name, { clientX: node.x + x, clientY: node.y + y, cancelable: true });
        input.dispatchEvent(event);
        return event;
      };
      pointer('mousemove', 75, 5);
      expect(events).toEqual(['initialize', 'enter', 'move:column-header']);
      const since = renderContext.calls.length;
      expect(pointer('mousedown', 75, 5).defaultPrevented).toBe(true);
      expect(pressed).toHaveBeenCalledTimes(1);
      expect(sheet.queries.run(readPressed, undefined)).toBe(true);
      expect(committed).toHaveBeenCalled();
      disposeCommit();
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.slice(since)).toContainEqual({ name: 'rect', args: [17, 18, 7, 8] });
      expect(node.adapter.getView().selection.readActiveCell()).toEqual([0, 0]);
      captured?.onMove?.({ view: { x: node.x + 45, y: node.y + 15 } });
      expect(capturedMove).toHaveBeenCalledWith({ view: { x: 45, y: 15 } });
      captured?.onRelease({ view: { x: node.x + 55, y: node.y + 25 } });
      expect(capturedRelease).toHaveBeenCalledWith({ view: { x: 55, y: 25 } });
      pointer('mouseup', 75, 5);
      pointer('click', 75, 5);
      pointer('dblclick', 75, 5);
      pointer('mousemove', 75, node.height + 10);
      expect(events).toEqual(['initialize', 'enter', 'move:column-header', 'up', 'click', 'doubleClick', 'leave']);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(docSelection);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
    } finally {
      editor.destroy();
    }
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it('BUG-1493 keeps sticky header text attached when a horizontal scrollbar occupies the last strip', () => {
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      content: [{ type: DocTableNodeType.Row, content: ['X','Y','Z'].map(value => ({
        type: DocTableNodeType.Cell, content: [createRichDocument(value)[0]],
      })) }],
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 349, height: 250 }, paragraphs: [], document: [table],
      plugins: [DocTableSheetAdapterPlugin], viewExtensions: [DocSheetTableView],
    });
    try {
      const layout = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()!;
      const block = layout.layoutCache.getBlockByIndex(0)!;
      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const node = scene.getNodeByNodeKey(block.id) as DocSheetTableBlockNode;
      const sheet = node.adapter.getView();
      sheet.commands.run(SelectRangeCommand, { anchor: [0,0], focus: [0,0] });
      const visible = { x: 0, y: 0, width: node.width, height: node.height };
      const overlay = sheet.renderViews(true, visible);
      sheet.renderContent({ ...visible, width: 240, height: 45 });
      const start = renderContext.calls.length;
      for (const layer of overlay) for (const child of layer.nodes) child.drawScene(renderContext);
      const labels = renderContext.calls.slice(start).filter(call => call.name === 'fillText').map(call => String(call.args[0]));
      expect(labels).toEqual(expect.arrayContaining(['A','B','1']));
    } finally { editor.destroy(); }
  });

  it('translates shared Sheet and Doc cell commands without rebuilding the mounted Sheet', () => {
    const input = new EventTarget();
    const cell = (text: string, attrs = {}) => ({
      type: DocTableNodeType.Cell,
      attrs,
      content: [{ type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType, text }] }],
    });
    const table = DocNodeRegistry.create({
      type: DocTableNodeType.Table,
      content: [
        {
          type: DocTableNodeType.Row,
          content: [cell('MERGED', { [DocTableCellAttribute.ColumnSpan]: 2 }), cell('RIGHT')],
        },
        { type: DocTableNodeType.Row, content: [cell('A2'), cell('B2')] },
      ],
    });
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 200, height: 250 },
      paragraphs: [],
      document: [table, createRichDocument('AFTER')[0]],
      plugins: [DocTableSheetAdapterPlugin],
      viewExtensions: [DocSheetTableView, DocZoomView],
      platform: createDocPointerPlatform(input),
      cursorEngine: RecordingDocCursorEngine,
    });
    const cursor = container.resolve<RecordingDocCursorEngine>(CursorEngine.symbol);
    try {
      expect(editor.commands.has(ReplaceDocTableCellContentsCommand)).toBe(true);
      const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
      const read = () => core.getDocRenderLayoutState()!;
      const before = editor.queries.run(ReadDocDocumentQuery, undefined);
      const block = read().layoutCache.getBlockByIndex(0)!;
      expect(block.rect).toEqual({ x: 0, y: 0, width: 200, height: 108 });
      expect(block.boxes).toBeUndefined();
      expect(read().layoutCache.getBlockByIndex(1)!.rect).toMatchObject({ width: 200 });
      expect(read().layoutCache.getBlockByIndex(1)!.rect.y).toBeGreaterThanOrEqual(108);
      expect(read().documentRect.width).toBe(200);
      editor.commands.run(SetDocZoomCommand, 2);
      expect(read().layoutCache.getBlockByIndex(0)!.rect).toEqual({ ...block.rect, width: 100, height: 96 });
      expect(read().documentRect.width).toBe(100);
      editor.commands.run(SetDocZoomCommand, 0.5);
      expect(read().layoutCache.getBlockByIndex(0)!.rect).toEqual({ ...block.rect, width: 350, height: 120 });
      expect(read().documentRect.width).toBe(400);
      editor.commands.run(SetDocZoomCommand, 1);
      expect(read().layoutCache.getBlockByIndex(0)!.rect).toEqual(block.rect);
      expect(renderContext.calls).toContainEqual({ name: 'fillText', args: ['MERGED', 54, expect.any(Number)] });
      for (const args of [
        [0, 0, 50, 24],
        [50, 0, 100, 24],
        [150, 0, 100, 24],
        [0, 24, 50, 24],
        [0, 48, 50, 24],
      ]) {
        expect(renderContext.calls).toContainEqual({ name: 'rect', args });
      }
      for (const label of ['A', '1', '2']) {
        expect(renderContext.calls).toContainEqual({ name: 'fillText', args: [label, expect.any(Number), expect.any(Number)] });
      }

      const narrowOrigin = read().documentRect;
      const wheel = new WheelEvent('wheel', { clientX: narrowOrigin.x + 100, clientY: narrowOrigin.y + 35, deltaX: 150, cancelable: true });
      input.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(true);
      const scrolledPaint = renderContext.calls.length;
      editor.commands.run(RenderDocCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.slice(scrolledPaint).some((call) => call.name === 'fillText' && call.args[0] === 'RIGHT')).toBe(true);
      expect(read().documentRect.width).toBe(200);
      expect(editor.observations.getSnapshot(DocViewportObservation)).toEqual({ x: 0, y: 0 });
      editor.commands.run(ResizeDocViewportCommand, { width: 600, height: 250 });
      expect(read().layoutCache.getBlockByIndex(0)!.rect).toEqual({ ...block.rect, width: 350, height: 96 });
      expect(read().documentRect.width).toBe(600);
      editor.commands.run(RenderDocViewportCommand, undefined);
      for (const label of ['A', 'B', 'C', '1', '2']) {
        expect(renderContext.calls).toContainEqual({ name: 'fillText', args: [label, expect.any(Number), expect.any(Number)] });
      }

      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const getTableNode = () => scene.getNodeByNodeKey(block.id) as DocSheetTableBlockNode;
      const adapter = getTableNode().adapter;
      const sheetView = adapter.getView();
      const expectRetained = () => {
        expect(getTableNode().adapter).toBe(adapter);
        expect(adapter.readView()).toBe(sheetView);
      };
      const docSelection = editor.queries.run(ReadDocSelectionQuery, undefined);
      const origin = read().documentRect;
      const hover = (x: number, y: number, token: CursorToken): void => {
        input.dispatchEvent(new MouseEvent('mousemove', { clientX: origin.x + x, clientY: origin.y + y }));
        expect(cursor.apply).toHaveBeenLastCalledWith(token);
      };
      hover(5, 5, CursorToken.Default);
      hover(105, 5, CursorToken.ColumnSelect);
      hover(5, 34, CursorToken.RowSelect);
      hover(215, 34, CursorToken.Cell);
      expect(cursor.mount).toHaveBeenCalledTimes(1);
      hover(25, 110, CursorToken.Text);
      hover(215, 34, CursorToken.Cell);
      input.dispatchEvent(new MouseEvent('mouseleave'));
      expect(cursor.apply).toHaveBeenLastCalledWith(CursorToken.Default);
      expect(cursor.mount).toHaveBeenCalledTimes(1);
      expect(cursor.unmount).not.toHaveBeenCalled();
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(docSelection);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      const select = (x: number, y: number, rect: number[]): void => {
        const start = renderContext.calls.length;
        const click = new MouseEvent('mousedown', { clientX: origin.x + x, clientY: origin.y + y, cancelable: true });
        const selectionRender = jest.spyOn(SheetSelectionView.prototype, 'render');
        try {
          input.dispatchEvent(click);
          editor.commands.run(RenderDocViewportCommand, undefined);
          expect(click.defaultPrevented).toBe(true);
          const bounds = { x: rect[0] - 1, y: rect[1] - 1, width: rect[2] + 2, height: rect[3] + 2 };
          const outline = selectionRender.mock.results.flatMap((result) => result.type === 'return' ? result.value : [])
            .reverse().find((node) => node.properties.semanticRole === SheetSelectionRenderSemantics.outlineRole);
          expect(outline?.positionRect).toMatchObject(bounds);
          expect(renderContext.calls.slice(start)).toContainEqual({ name: 'rect', args: rect });
        } finally {
          selectionRender.mockRestore();
        }
      };
      select(215, 24, [51, 25, 198, 22]); // The first body pixel selects the merged cell.
      const expectHeaderHighlight = (since: number, labels: string[]): void => {
        const calls = renderContext.calls.slice(since);
        const background = calls.map((call) => call.name === 'setFillStyle' &&
          call.args[0] === sheetHeaderHighlightPluginConfig.headerHighlightBackgroundColor).lastIndexOf(true);
        expect(background).toBeGreaterThanOrEqual(0);
        expect(calls).toContainEqual({ name: 'setFillStyle', args: [sheetHeaderHighlightPluginConfig.headerHighlightActiveBorderColor] });
        for (const label of labels) {
          expect(calls.slice(background + 1)).toContainEqual({ name: 'fillText', args: [label, expect.any(Number), expect.any(Number)] });
        }
      };
      let headerPaintStart = renderContext.calls.length;
      select(315, 9, [251, 25, 98, 46]);
      expectHeaderHighlight(headerPaintStart, ['C', '1', '2']);
      headerPaintStart = renderContext.calls.length;
      select(9, 60, [51, 49, 298, 22]);
      expectHeaderHighlight(headerPaintStart, ['A', 'B', 'C', '2']);
      select(9, 9, [51, 25, 298, 46]);
      expect(getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined))).toMatchObject({ type: "table", mode: DocTableSelectionMode.All });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      headerPaintStart = renderContext.calls.length;
      input.dispatchEvent(new MouseEvent('mousedown', { clientX: origin.x + 25, clientY: origin.y + 110 }));
      expect(renderContext.calls.slice(headerPaintStart)).not.toContainEqual({
        name: 'setFillStyle', args: [sheetHeaderHighlightPluginConfig.headerHighlightBackgroundColor],
      });

      const bindings = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
      const keyboard = container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol);
      const nativeText = container.resolve<HeadlessTextInput>(TextInput.symbol);
      const typeText = (text: string) => nativeText.dispatchText({ kind: TextInputKind.Text, text });
      const assertPainted = (text: string, since: number) => {
        editor.commands.run(RenderDocViewportCommand, undefined);
        expect(renderContext.calls.slice(since)).toContainEqual({
          name: 'fillText',
          args: [text, expect.any(Number), expect.any(Number)],
        });
      };

      expect(keyboard.dispatch({ key: 'Tab' })).toBe(false); // A paragraph leaves Tab to native focus traversal.
      select(215, 24, [51, 25, 198, 22]);
      expect(keyboard.dispatch({ key: 'Tab' })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([0, 2]);
      expect(keyboard.dispatch({ key: 'Tab' })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([0, 2]);
      expect(keyboard.dispatch({ key: 'Tab', shiftKey: true })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([0, 0]);
      const rectangle = { anchor: { row: 1, column: 0 }, head: { row: 1, column: 1 } };
      sheetView.commands.run(SelectRangeCommand, { anchor: [1, 0], focus: [1, 1] });
      expect(keyboard.dispatch({ key: 'Tab' })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([1, 0]);
      expect(getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined)))
        .toMatchObject({ ...rectangle, activeCell: { row: 1, column: 0 } });
      expect(keyboard.dispatch({ key: 'Tab', shiftKey: true })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([1, 1]);
      expect(getPrimaryDocSelection(editor.queries.run(ReadDocSelectionQuery, undefined))).toMatchObject(rectangle);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      const readStyle = () => sheetView.queries.run(ReadSheetCellStyleQuery, [1, 0]);
      const readBorder = () => sheetView.queries.run(ReadSheetCellBorderQuery, { row: 1, column: 0 });
      const originalStyle = readStyle();
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.Fill, fill: '#fce8a3' });
      const stroke = { color: '#bb2244', style: SheetBorderLineStyle.Dashed };
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.Border,
        preset: SheetBorderPreset.All, stroke });
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.VerticalAlignment,
        alignment: SheetVerticalAlignment.Bottom });
      expectRetained();
      expect(readStyle()).toMatchObject({ fill: '#fce8a3', verticalAlign: SheetVerticalAlignment.Bottom });
      expect(readBorder()).toMatchObject({ bottom: stroke });
      const paintedFormat = renderContext.calls.length;
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.slice(paintedFormat)).toContainEqual({ name: 'setFillStyle', args: ['#fce8a3'] });
      expect(renderContext.calls.slice(paintedFormat)).toContainEqual({ name: 'setStrokeStyle', args: ['#bb2244'] });
      editor.commands.run(UndoDocCommand, undefined);
      expect(readStyle()).toMatchObject({ verticalAlign: SheetVerticalAlignment.Center });
      editor.commands.run(UndoDocCommand, undefined);
      expect(readBorder()).toBeNull();
      editor.commands.run(UndoDocCommand, undefined);
      expect(readStyle()).toEqual(originalStyle);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      // Range clipboard actions use the active Sheet while the Doc owns the history.
      select(65, 60, [51, 49, 98, 22]);
      const clipboard = bindings.getEmbeddedInputOwner()!.clipboard!;
      sheetView.commands.run(SelectRangeCommand, { anchor: [1, 0], focus: [1, 1] });
      const copied = clipboard.onCopy?.();
      expect(copied?.formats['text/plain']).toBe('A2\tB2');
      expect(copied?.formats[SHEET_CLIPBOARD_MIME_TYPE]).toBeDefined();
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      select(65, 60, [51, 49, 98, 22]);
      clipboard.onPaste?.({ formats: { 'text/plain': '001\tTRUE' } });
      const pasted = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(pasted.document[0].content[1].content).toMatchObject([
        { content: [{ content: [{ text: '001' }] }] },
        { content: [{ content: [{ text: 'TRUE' }] }] },
      ]);
      expectRetained();
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(pasted);
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expectRetained();

      // Invalid logical coordinates reject the entire edit, even with valid physical content.
      const pasteSource = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
      expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
        table: pasteSource, tableIndex: 0, cells: [{ row: 1, column: 0, content: createRichDocument('rejected') }],
        formats: { [DocTableCellFormatAttribute.Fill]: [createUpdateCellOTOperation([1, 3], '#ff0000', null)] },
      }).applied).toBe(false);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);

      // A structured range transfers three independent owners in the same history item as its contents.
      select(65, 60, [51, 49, 98, 22]);
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.Fill, fill: '#fce8a3' });
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.Border,
        preset: SheetBorderPreset.All, stroke });
      editor.commands.run(FormatDocTableCellsCommand, { attribute: DocTableCellFormatAttribute.VerticalAlignment,
        alignment: SheetVerticalAlignment.Bottom });
      sheetView.commands.run(SelectRangeCommand, { anchor: [1, 0], focus: [1, 1] });
      const copiedFormats = clipboard.onCopy!()!.formats;
      const styledRange = { formats: { 'text/plain': copiedFormats['text/plain']!,
        [SHEET_CLIPBOARD_MIME_TYPE]: copiedFormats[SHEET_CLIPBOARD_MIME_TYPE]! } };
      for (let i = 0; i < 3; i++) keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      select(165, 60, [151, 49, 98, 22]);
      clipboard.onPaste?.(styledRange);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expect(sheetView.queries.run(ReadSheetCellStyleQuery, [1, 1])).toEqual(originalStyle);
      expect(sheetView.queries.run(ReadSheetCellBorderQuery, { row: 1, column: 1 })).toBeNull();
      select(65, 60, [51, 49, 98, 22]);
      clipboard.onPaste?.(styledRange);
      const styled = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(styled.document[0].attrs).toMatchObject({
        cellFills: { data: ['#fce8a3'], indptr: [0], indices: [0, 0, 1] },
        cellVerticalAlignments: { data: ['bottom'] },
        cellBorders: { data: expect.arrayContaining([expect.objectContaining({ bottom: stroke })]) },
      });
      expectRetained();
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expect(readStyle()).toEqual(originalStyle);
      expect(readBorder()).toBeNull();
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(styled);
      expect(readStyle()).toMatchObject({ fill: '#fce8a3', verticalAlign: SheetVerticalAlignment.Bottom });
      expect(readBorder()).toMatchObject({ bottom: stroke });
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expectRetained();

      // A paste that reaches a ragged table hole must roll back every changed cell.
      select(165, 60, [151, 49, 98, 22]);
      const reader = sheetView.queries.run(ReadSheetCellDataQuery, undefined);
      const formerB2 = reader.getItem(1, 1);
      clipboard.onPaste?.({ formats: { 'text/plain': 'NEW B2\tHOLE' } });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expect(reader.getItem(1, 1)).toEqual(formerB2);
      expect(reader.getItem(1, 2)).toBeNull();
      expectRetained();

      // Even a direct Sheet paste requesting all channels keeps the Doc table's geometry.
      select(215, 24, [51, 25, 198, 22]);
      const mergedCopy = decodeSheetClipboardFormats(clipboard.onCopy?.()?.formats ?? {});
      expect(mergedCopy?.structured?.merges).toHaveLength(1);
      expect(sheetView.commands.run(PasteRangeCommand, {
        payload: mergedCopy!, target: [1, 0], mode: SheetPasteMode.All,
      }).success).toBe(true);
      const mergedPaste = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(mergedPaste.document[0].content[1].content).toMatchObject([
        { attrs: {}, content: [{ content: [{ text: 'MERGED' }] }] },
        { attrs: {}, content: [{ content: [{ text: '' }] }] },
      ]);
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expectRetained();

      // Cut commits the same Doc selection transaction after a successful clipboard write.
      select(65, 60, [51, 49, 98, 22]);
      const cancelledCut = clipboard.onCut?.();
      expect(cancelledCut?.data.formats['text/plain']).toBe('A2');
      cancelledCut?.cancel?.();
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      select(65, 60, [51, 49, 98, 22]);
      const cut = clipboard.onCut?.();
      expect(cut?.data.formats['text/plain']).toBe('A2');
      cut?.commit();
      const cleared = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(cleared.document[0].content[1].content[0]).toMatchObject({ content: [{ content: [{ text: '' }] }] });
      select(165, 60, [151, 49, 98, 22]);
      clipboard.onPaste?.(cut!.data);
      const moved = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(moved.document[0].content[1].content).toMatchObject([
        { content: [{ content: [{ text: '' }] }] },
        { content: [{ content: [{ text: 'A2' }] }] },
      ]);
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(cleared);
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expectRetained();

      select(215, 24, [51, 25, 198, 22]); // Covered position of the merged anchor.
      let paintStart = renderContext.calls.length;
      const readEditModel = jest.spyOn(SheetCellEditorPlugin.prototype, 'readEditModel');
      const renderEditor = jest.spyOn(SheetCellEditorView.prototype, 'render');
      try {
        typeText('LOCAL');
        expect(readEditModel.mock.results.some((result) => result.type === 'return' && result.value)).toBe(true);
        assertPainted('LOCAL', paintStart);
        expect(renderEditor).toHaveBeenCalled();
        hover(215, 34, CursorToken.Text);
      } finally {
        readEditModel.mockRestore();
        renderEditor.mockRestore();
      }
      // Only the commit writes to the source, including the merged anchor.
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      expect(keyboard.dispatch({ key: 'Tab' })).toBe(true);
      expect(sheetView.selection.readActiveCell()).toEqual([0, 2]);
      expect(cursor.apply).toHaveBeenLastCalledWith(CursorToken.Cell);
      expectRetained();
      const committed = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(committed.document[0].content[0].content[0]).toMatchObject({
        attrs: { [DocTableCellAttribute.ColumnSpan]: 2 },
        content: [{ content: [{ text: 'LOCAL' }] }],
      });
      expect(committed.document[0].content[0].content[1]).toEqual(before.document[0].content[0].content[1]);
      paintStart = renderContext.calls.length;
      editor.commands.run(RenderDocCommand, undefined);
      assertPainted('LOCAL', paintStart);
      paintStart = renderContext.calls.length;
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
      assertPainted('MERGED', paintStart);
      expectRetained();
      paintStart = renderContext.calls.length;
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(committed);
      assertPainted('LOCAL', paintStart);
      expectRetained();

      select(265, 34, [251, 25, 98, 22]);
      keyboard.dispatch({ key: 'F2' });
      keyboard.dispatch({ key: 'a', ctrlKey: true });
      typeText('DISCARDED');
      expect(keyboard.dispatch({ key: 'Escape' })).toBe(true);
      paintStart = renderContext.calls.length;
      editor.commands.run(RenderDocCommand, undefined);
      assertPainted('RIGHT', paintStart);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(committed);

      // The third logical column is the second source child beside the merge.
      select(265, 34, [251, 25, 98, 22]);
      typeText('EDITED RIGHT');
      select(65, 60, [51, 49, 98, 22]); // Click-away commits and selects the new cell.
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].content[1])
        .toMatchObject({ content: [{ content: [{ text: 'EDITED RIGHT' }] }] });
      typeText('123');
      keyboard.dispatch({ key: 'Enter' });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[1].content[0])
        .toMatchObject({ content: [{ content: [{ text: '123' }] }] });

      expectRetained();
      // A logical hole in a ragged imported row has no source cell. Reject and restore it in place.
      const raggedBefore = editor.queries.run(ReadDocDocumentQuery, undefined);
      select(265, 60, [251, 49, 98, 22]);
      typeText('NO SOURCE CELL');
      keyboard.dispatch({ key: 'Enter' });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(raggedBefore);
      expectRetained();
      keyboard.dispatch({ key: 'F2' });
      keyboard.dispatch({ key: 'a', ctrlKey: true });
      expect(getTableNode().readSelectedEditText()).toBe('');
      keyboard.dispatch({ key: 'Escape' });

      const originalSource = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
      select(265, 34, [251, 25, 98, 22]);
      typeText('PENDING');
      // A Doc command on another cell translates to one Sheet update and keeps the draft.
      expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
        table: originalSource, tableIndex: 0, cells: [{ row: 0, column: 0, content: createRichDocument('DOC UPDATE') }],
      }).applied).toBe(true);
      expectRetained();
      expect(getTableNode().isEditing()).toBe(true);
      keyboard.dispatch({ key: 'a', ctrlKey: true });
      expect(getTableNode().readSelectedEditText()).toBe('PENDING');
      keyboard.dispatch({ key: 'Escape' });

      // Updating the cell being edited cancels the stale draft but retains the Sheet runtime.
      const source = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
      select(215, 24, [51, 25, 198, 22]);
      typeText('STALE DRAFT');
      expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
        table: source, tableIndex: 0, cells: [{ row: 0, column: 0, content: createRichDocument('NEW SOURCE') }],
      }).applied).toBe(true);
      expectRetained();
      expect(getTableNode().isEditing()).toBe(false);
      keyboard.dispatch({ key: 'F2' });
      keyboard.dispatch({ key: 'a', ctrlKey: true });
      expect(getTableNode().readSelectedEditText()).toBe('NEW SOURCE');
      keyboard.dispatch({ key: 'Escape' });

      const viewportCommands: string[] = [];
      const stopViewportTrace = sheetView.commands.subscribe((event) => {
        if (event.phase === CommandExecutionPhase.Started) viewportCommands.push(event.id);
      });
      editor.commands.run(RenderDocViewportCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(viewportCommands).not.toContain('view.resizeEmbeddedViewport');
      const beforeResize = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(sheetView.commands.run(ResizeSheetRowsCommand, { index: 0, size: 40 }).success).toBe(true);
      expect(sheetView.commands.run(ResizeSheetColumnsCommand, { sizes: [{ index: 0, size: 140 }, { index: 2, size: 80 }] }).success).toBe(true);
      expect(viewportCommands).toContain('view.resizeEmbeddedViewport');
      stopViewportTrace();
      const resized = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(resized.document[0].attrs).toMatchObject({
        rowHeights: { shape: [1, 2], defaultValue: 24, data: [40], indices: [0, 1], indptr: [0] },
        columnWidths: { shape: [1, 3], defaultValue: 100, data: [140, 80], indices: [0, 2], indptr: [0, 2] },
      });
      expect(resized.document[0].content).toEqual(beforeResize.document[0].content);
      expect(getTableNode().positionRect).toMatchObject({ width: 370, height: 88 });
      expectRetained();
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(beforeResize);
      expect(getTableNode().positionRect).toMatchObject({ width: 350, height: 72 });
      expectRetained();
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      keyboard.dispatch({ key: 'y', ctrlKey: true });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(resized);
      expectRetained();
      keyboard.dispatch({ key: 'z', ctrlKey: true });
      keyboard.dispatch({ key: 'z', ctrlKey: true });

      const staleTable = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
      select(215, 24, [51, 25, 198, 22]);
      typeText('UNCOMMITTED');
      const next = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      const text = next[0].content[0].content[0].content[0].content[0] as TextNode;
      text.text = 'UPDATED';
      editor.commands.run(LoadDocumentCommand, { document: next });
      expect(getTableNode().adapter).not.toBe(adapter);
      expect(adapter.readView()).toBeUndefined();
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(renderContext.calls.some((call) => call.name === 'fillText' && call.args[0] === 'UPDATED')).toBe(true);
      const updated = editor.queries.run(ReadDocDocumentQuery, undefined);
      expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
        table: staleTable, tableIndex: 0, cells: [{ row: 0, column: 0, content: createRichDocument('STALE') }],
      }).applied).toBe(false);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(updated);
      select(215, 24, [51, 25, 198, 22]);
      keyboard.dispatch({ key: 'F2' });
      keyboard.dispatch({ key: 'a', ctrlKey: true });
      expect(bindings.getEmbeddedInputOwner()?.clipboard?.onCopy?.()?.formats['text/plain']).toBe('UPDATED');
      keyboard.dispatch({ key: 'Escape' });
    } finally {
      editor.destroy();
    }
    expect(cursor.unmount).toHaveBeenCalledTimes(1);
  });

  it('keeps retained Doc plugin teardown under editor ownership', () => {
    let selection: SelectionPlugin | undefined;
    @Injectable()
    class RetainSelectionPlugin extends DocPlugin<null> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol('RetainSelectionPlugin');
      public constructor() {
        super({ key: new PluginKey('RetainSelectionPlugin'), state: null });
      }
      public configure(context: DocPluginSetupContext): void {
        selection = context.container.resolve<SelectionPlugin>(SelectionPlugin.symbol);
      }
      public registerState() {
        return { key: this.key, state: null };
      }
      public apply(): null {
        return null;
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      plugins: [RetainSelectionPlugin],
      adapters: createDefaultDocAdapters(),
    });
    try {
      expect(() => selection!.onEditorDestroy()).toThrow('editor.commands.run');
      expect(() => SelectionPlugin.prototype.onEditorDestroy.call(selection)).toThrow('editor.commands.run');
      expect(() => Object.defineProperty(selection, 'onEditorDestroy', { value: () => void 0 })).toThrow();
      expect(() => Object.defineProperty(selection, 'assertRuntimeWriteAllowed', { value: () => void 0 })).toThrow();
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    } finally {
      editor.destroy();
    }
  });
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(function ignoreDocPluginPriorityWarning() {});
    capturedDocResize = null;
    publishDocScroll = null;
    recordedKeyboard = null;
  });

  afterEach(() => {
    warnSpy.mockRestore();
    container.reset();
  });

  it('requires a command to change assembled document defaults', () => {
    const { editor } = createRecordingDocEditor({ viewport: { width: 320, height: 200 }, paragraphs: ['one'] });
    try {
      const config = editor.services.require(DocRuntimeCapability.Config);
      expect(() => config.updateDefaultConfigOverrides({ docFontSize: 20 })).toThrow('editor.commands.run');
      expect(() => {
        (config.getDefaultConfig().incrementalRenderPolicyLimits as { maxCopyCount: number }).maxCopyCount = 1;
      }).toThrow();
      editor.commands.run(UpdateDocDefaultConfigCommand, { docFontSize: 20 });
      expect(config.getDefaultConfig().docFontSize).toBe(20);
    } finally {
      editor.destroy();
    }
  });

  it('assembles a standalone document editor with a narrow public API', () => {
    const changes: string[] = [];
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha', 'Beta') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new HeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
      contentRect(viewport) {
        return {
          x: 8,
          y: 12,
          width: viewport.width - 16,
          height: viewport.height - 24,
        };
      },
    });
    editor.observations.subscribe(DocDocumentObservation, (change) => changes.push(change.text));

    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha\nBeta');
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).not.toBe(
      editor.queries.run(ReadDocDocumentQuery, undefined).document,
    );
    expect(editor.commands.getRegisteredCommandIds()).toEqual(
      expect.arrayContaining([
        ApplyDocViewportScrollCommand.id,
        ClearDocCompositionCommand.id,
        DeleteDocBackwardCommand.id,
        InsertDocTextCommand.id,
        LoadDocumentCommand.id,
        MoveDocCursorCommand.id,
        RenderDocViewportCommand.id,
        RenderDocCommand.id,
        ResizeDocViewportCommand.id,
        SelectAllDocCommand.id,
        SetDocCompositionCommand.id,
      ]),
    );

    editor.commands.run(LoadDocumentCommand, { document: createRichDocument('Gamma') });

    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Gamma');
    expect(changes).toEqual(['Alpha\nBeta', 'Gamma']);
    expect(() => editor.commands.run(FocusDocCommand, undefined)).not.toThrow();
    expect(() => editor.commands.run(RenderDocCommand, undefined)).not.toThrow();
    expect(() => editor.destroy()).not.toThrow();
    expect(() => editor.destroy()).not.toThrow();
  });

  it('observes inline style availability and activation through contribution readers', () => {
    const editor = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: [],
      document: createRichParagraph(['bold', { bold: true }], ['plain']),
    }).editor;
    const states: InlineStyleState[] = [];
    editor.observations.subscribe(DocInlineStyleObservation, (state) => states.push(state));

    expect(states.at(-1)).toMatchObject({
      bold: { enabled: true, active: true },
      italic: { enabled: true, active: false },
      underline: { enabled: true, active: false },
      strikethrough: { enabled: true, active: false },
    });

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 4 },
      }),
    });
    expect(states.at(-1)?.['bold']).toEqual({ enabled: true, active: true, value: true });
    expect(states.at(-1)?.['italic']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SetDocBoldCommand, { bold: null });
    expect(states.at(-1)?.['bold']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 1], offset: 5 },
      }),
    });
    expect(states.at(-1)?.['bold']).toEqual({ enabled: true, active: false, value: null });

    editor.destroy();
  });

  it('observes the common selected font size through the inline-style observation', () => {
    const editor = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['font size'],
    }).editor;
    const states: InlineStyleState[] = [];
    editor.observations.subscribe(DocInlineStyleObservation, (state) => states.push(state));

    expect(states.at(-1)?.['fontSize']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SelectAllDocCommand, void 0);
    expect(states.at(-1)?.['fontSize']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SetDocFontSizeCommand, { fontSize: 24 });
    expect(states.at(-1)?.['fontSize']).toEqual({ enabled: true, active: false, value: 24 });

    editor.commands.run(SetDocFontSizeCommand, { fontSize: null });
    expect(states.at(-1)?.['fontSize']).toEqual({ enabled: true, active: false, value: null });

    editor.destroy();
  });

  it('observes the common selected font family through the inline-style observation', () => {
    const editor = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['font family'],
    }).editor;
    const states: InlineStyleState[] = [];
    editor.observations.subscribe(DocInlineStyleObservation, (state) => states.push(state));

    expect(states.at(-1)?.['fontFamily']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SelectAllDocCommand, void 0);
    expect(states.at(-1)?.['fontFamily']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SetDocFontFamilyCommand, { fontFamily: 'Noto Sans' });
    expect(states.at(-1)?.['fontFamily']).toEqual({ enabled: true, active: false, value: 'Noto Sans' });

    editor.commands.run(SetDocFontFamilyCommand, { fontFamily: null });
    expect(states.at(-1)?.['fontFamily']).toEqual({ enabled: true, active: false, value: null });

    editor.destroy();
  });

  it('observes and mutates the common selected text color through the inline-style observation', () => {
    const editor = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['text color'],
    }).editor;
    const states: InlineStyleState[] = [];
    editor.observations.subscribe(DocInlineStyleObservation, (state) => states.push(state));

    expect(states.at(-1)?.['color']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SelectAllDocCommand, void 0);
    expect(states.at(-1)?.['color']).toEqual({ enabled: true, active: false, value: null });

    editor.commands.run(SetDocTextColorCommand, { color: '#256cfb' });
    expect(states.at(-1)?.['color']).toEqual({ enabled: true, active: false, value: '#256cfb' });

    editor.commands.run(SetDocTextColorCommand, { color: null });
    expect(states.at(-1)?.['color']).toEqual({ enabled: true, active: false, value: null });

    editor.destroy();
  });

  it('applies paragraph line spacing and after-spacing through reflow commands', () => {
    const editor = createRecordingDocEditor({
      viewport: { width: 320, height: 180 },
      paragraphs: ['first', 'second'],
    }).editor;

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [1, 0], offset: 6 },
      }),
    });
    editor.commands.run(SetDocLineSpacingCommand, { lineSpacing: { mode: 'multiple', value: 1.5 } });
    editor.commands.run(SetDocParagraphSpacingAfterCommand, { spacingAfter: 12 });

    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document.map((node) => node.attrs)).toEqual([
      { lineSpacing: { mode: 'multiple', value: 1.5 }, spacingAfter: 12 },
      { lineSpacing: { mode: 'multiple', value: 1.5 }, spacingAfter: 12 },
    ]);

    editor.commands.run(SetDocLineSpacingCommand, { lineSpacing: null });
    editor.commands.run(SetDocParagraphSpacingAfterCommand, { spacingAfter: null });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document.map((node) => node.attrs)).toEqual([{}, {}]);
    editor.destroy();
  });

  it('binds document Core and runtime to one plugin manager', () => {
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new HeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const manager = container.resolve<PluginManager>(PluginManager.symbol);
    const renderEngine = container.resolve<DocRenderEngine>(DocRenderEngine.symbol);

    expect('pluginManager' in core).toBe(false);
    expect(container.resolve(RenderEngine.symbol)).toBe(renderEngine);
    const pluginKeys = manager.getAllPlugins().map((plugin) => plugin.key.key);
    expect(pluginKeys.some((key) => key.startsWith('DocInput'))).toBe(true);
    expect(pluginKeys.some((key) => key.startsWith('DocParagraph'))).toBe(true);
    expect(pluginKeys).not.toContain(DocContentViewKey.key);
    expect(
      core
        .getViewExtensions()
        .getAll()
        .some((view) => view.key === DocContentViewKey),
    ).toBe(true);

    editor.destroy();
  });

  it('routes viewport resize and scroll through document commands', async () => {
    const commandEvents: string[] = [];
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: {
        document: createRichDocument(...Array.from({ length: 40 }, (_, index) => `Paragraph ${index}`)),
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: ResizableDocPlatform,
        scroller: PublishingDocScroller,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    editor.commands.subscribe(function recordCompletedDocViewportCommand(event): void {
      if (event.phase === CommandExecutionPhase.Completed) commandEvents.push(event.id);
    });

    capturedDocResize?.({ width: 400, height: 240 });
    publishDocScroll?.({ x: 0, y: 0, deltaX: 0, deltaY: -24 });
    await nextAnimationFrame();

    expect(commandEvents).toEqual(
      expect.arrayContaining([
        ResizeDocViewportCommand.id,
        ApplyDocViewportScrollCommand.id,
        RenderDocViewportCommand.id,
      ]),
    );

    editor.destroy();
  });

  it('exposes block geometry and node actions without installing drag sorting', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 320, height: 180 },
      paragraphs: ['one', 'two'],
    });
    try {
      const [first, second] = editor.queries.run(ReadDocBlockBoundsQuery, undefined);
      expect([first.index, second.index]).toEqual([0, 1]);
      expect(editor.queries.run(ReadDocBlockInteractionQuery, first.index)).toMatchObject({ id: first.id });
      expect(editor.commands.has(HandleDocBlockGestureCommand)).toBe(false);
      expect(editor.queries.has(ReadDocBlockDragSourceQuery)).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained view teardown before clearing a live Doc block gesture', () => {
    let editorContainer!: Container;
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('one', 'two') },
      adapters: createDefaultDocAdapters((value) => { editorContainer = value; }),
      viewExtensions: [DocBlockSortView],
    });
    try {
      const view = editorContainer.resolve<DocBlockSortView>(DocBlockSortView.symbol);
      const selection: DocBlockSelection = {
        id: 'block', groupId: 'block', type: DocSelectionType.Block, parentPath: [], from: 0, to: 1,
      };
      editor.commands.run(SetDocSelectionCommand, { selection: { selections: [selection], primary: null } });
      const source = editor.queries.run(ReadDocBlockInteractionQuery, 0)!;
      expect(editor.queries.run(ReadDocBlockDragSourceQuery, 0)).toMatchObject({ id: source.id, moveCommandId: source.moveCommandId });
      expect(editor.queries.run(ReadDocBlockDragSourceQuery, 1)).toBeNull();
      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.Begin, index: 0, id: source.id,
        pointer: { pointerId: 1, point: { x: 10, y: 10 }, width: 320, height: 180 },
      });
      expect(() => view.destroyView()).toThrow('editor.commands.run');
      expect(editor.queries.run(ReadDocBlockGestureQuery, undefined)).toMatchObject({ pointerId: 1 });
      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Cancel });
      expect(editor.queries.run(ReadDocBlockGestureQuery, undefined)).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it('repositions visible blocks during a drag and changes the document only on drop', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 320, height: 180 },
      paragraphs: ['Alpha', 'Bravo', 'Charlie'],
      viewExtensions: [DocBlockSortView],
    });
    let now = 1000;
    const clock = jest.spyOn(container.resolve<Platform>(Platform.symbol), 'now').mockImplementation(() => now);
    const measure = jest.spyOn(DocRenderLayoutService.prototype, 'prepareRenderLayout');
    const remeasureViewport = jest.spyOn(DocRenderLayoutService.prototype, 'prepareViewportLayout');
    try {
      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const readBlocks = () => scene.getPluginNodes(DocContentViewKey.key).filter(isDocBlockNode).sort(compareDocBlockNodes);
      const readTops = () => readBlocks().map((node) => node.y);
      const readLefts = () => readBlocks().map((node) => node.x);
      const readDocument = () => editor.queries.run(ReadDocCommittedStateQuery, undefined).document;
      const original = readDocument();
      const originalTops = readTops();
      const originalLefts = readLefts();
      const [first, , third] = editor.queries.run(ReadDocBlockBoundsQuery, undefined);
      const selection: DocBlockSelection = {
        id: 'block', groupId: 'block', type: DocSelectionType.Block, parentPath: [], from: 2, to: 3,
      };
      editor.commands.run(SetDocSelectionCommand, { selection: { selections: [selection], primary: null } });
      measure.mockClear();
      remeasureViewport.mockClear();
      const paint = (elapsed: number) => {
        now += elapsed;
        editor.commands.run(RenderDocViewportCommand, undefined);
      };
      const pointerAt = (y: number, x = 90) => ({ pointerId: 1, point: { x, y }, width: 320, height: 180 });
      const dragAboveFirst = () => {
        editor.commands.run(HandleDocBlockGestureCommand, {
          phase: DocBlockGesturePhase.Begin, index: 2, id: third.id, pointer: pointerAt(third.rect.y + 1),
        });
        editor.commands.run(HandleDocBlockGestureCommand, {
          phase: DocBlockGesturePhase.Update, pointer: pointerAt(first.rect.y + 1, 148),
        });
      };

      dragAboveFirst();
      paint(55);
      expect(readTops()[2]).toBe(originalTops[0]);
      expect(readLefts()).toEqual([originalLefts[0], originalLefts[1], originalLefts[2] + 58]);
      const dragBackground = () => scene.getPluginNodes(DocContentViewKey.key).find((node) => node.nodeKey.endsWith(':move-background'));
      expect(dragBackground()?.x).toBeLessThan(readLefts()[2]);
      expect(dragBackground()?.properties.stroke).toBeUndefined();
      expect(scene.getPluginNodes(DocContentViewKey.key).find((node) => node.nodeKey.endsWith(':move-slot'))?.x).toBe(originalLefts[2]);
      expect(readTops()[0]).toBeGreaterThan(originalTops[0]);
      expect(readTops()[1]).toBeGreaterThan(originalTops[1]);
      const midpoint = readTops()[0];
      paint(150);
      expect(readTops()[0]).toBeGreaterThan(midpoint);
      expect(measure).not.toHaveBeenCalled();
      expect(remeasureViewport).not.toHaveBeenCalled();
      expect(readDocument()).toBe(original);
      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Cancel });
      paint(50);
      expect(readTops()[0]).toBeGreaterThan(originalTops[0]);
      expect(readLefts()[2]).toBeGreaterThan(originalLefts[2]);
      expect(readLefts()[2]).toBeLessThan(originalLefts[2] + 58);
      paint(150);
      expect(readTops()).toEqual(originalTops);
      expect(readLefts()).toEqual(originalLefts);
      expect(dragBackground()).toBeUndefined();
      expect(readDocument()).toBe(original);

      dragAboveFirst();
      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.End, pointer: pointerAt(first.rect.y + 1, 35),
      });
      expect(readDocument()).toEqual([original[2], original[0], original[1]]);
      paint(50);
      expect(readLefts()[0]).toBeLessThan(originalLefts[0]);
      paint(150);
      expect(readLefts()).toEqual(originalLefts);
      editor.commands.run(UndoDocCommand, undefined);
      expect(readDocument()).toEqual(original);
    } finally {
      clock.mockRestore();
      measure.mockRestore();
      remeasureViewport.mockRestore();
      editor.destroy();
    }
  });

  it('scrolls a held block group past its materialized window and stops after the gesture', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 320, height: 100 },
      paragraphs: Array.from({ length: 150 }, (_, index) => `Paragraph ${index}`),
      viewExtensions: [DocBlockSortView],
    });
    try {
      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const readDocument = () => editor.queries.run(ReadDocCommittedStateQuery, undefined).document;
      const readScroll = () => editor.observations.getSnapshot(DocViewportObservation).y;
      const original = readDocument();
      const selection: DocBlockSelection = {
        id: 'block', groupId: 'block', type: DocSelectionType.Block, parentPath: [], from: 0, to: 2,
      };
      editor.commands.run(SetDocSelectionCommand, { selection: { selections: [selection], primary: null } });
      const [first, source] = editor.queries.run(ReadDocBlockBoundsQuery, undefined);
      const pointerAt = (y: number) => ({ pointerId: 1, point: { x: 35, y }, width: 320, height: 100 });
      const tick = () => {
        editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Scroll });
        editor.commands.run(RenderDocViewportCommand, undefined);
      };
      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.Begin, index: 1, id: source.id, pointer: pointerAt(source.rect.y + 3),
      });
      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Update, pointer: pointerAt(98) });
      for (let frame = 0; frame < 60; frame++) tick();
      const bottomScroll = readScroll();
      expect(bottomScroll).toBeGreaterThan(500);
      expect(editor.queries.run(ReadDocVirtualLayoutQuery, undefined)!.rangeStart).toBeGreaterThan(0);
      const floating = scene.getPluginNodes(DocContentViewKey.key).find((node) => node.nodeKey === source.id);
      expect(floating?.y).toBeCloseTo(bottomScroll + 95);
      expect(scene.getPluginNodes(DocContentViewKey.key).find((node) => node.nodeKey === first.id)?.depth).toBe(3);
      expect(readDocument()).toBe(original);

      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Update, pointer: pointerAt(50) });
      tick();
      expect(readScroll()).toBe(bottomScroll);
      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Update, pointer: pointerAt(2) });
      tick();
      expect(readScroll()).toBeLessThan(bottomScroll);
      editor.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.End, pointer: pointerAt(2) });
      const afterDrop = readScroll();
      tick();
      expect(readScroll()).toBe(afterDrop);
      expect(readDocument()[0]).toEqual(original[2]);
      editor.commands.run(UndoDocCommand, undefined);
      expect(readDocument()).toEqual(original);
    } finally {
      editor.destroy();
    }
  });

  it('packs disjoint selected blocks into one drag card and restores the original gaps on undo', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 320, height: 240 },
      paragraphs: ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'],
      viewExtensions: [DocBlockSortView],
    });
    try {
      const scene = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
      const readDocument = () => editor.queries.run(ReadDocCommittedStateQuery, undefined).document;
      const original = readDocument();
      const bounds = editor.queries.run(ReadDocBlockBoundsQuery, undefined);
      const selections: DocBlockSelection[] = [1, 3].map((index) => ({
        id: `block:${index}`, groupId: `group:${index}`, type: DocSelectionType.Block,
        parentPath: [], from: index, to: index + 1,
      }));
      editor.commands.run(SetDocSelectionCommand, { selection: { selections, primary: null } });
      const pointerAt = (y: number) => ({ pointerId: 1, point: { x: 25, y }, width: 320, height: 240 });
      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.Begin, index: 3, id: bounds[3].id, pointer: pointerAt(bounds[3].rect.y + 1),
      });
      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.Update, pointer: pointerAt(bounds[0].rect.y + 1),
      });
      editor.commands.run(RenderDocViewportCommand, undefined);
      const content = scene.getPluginNodes(DocContentViewKey.key);
      expect(content.filter((node) => node.nodeKey.endsWith(':move-background'))).toHaveLength(1);
      const lifted = content.filter((node) => isDocBlockNode(node) && node.depth === 3).sort(compareDocBlockNodes);
      expect(lifted.map((node) => node.nodeKey)).toEqual([bounds[1].id, bounds[3].id]);
      expect(lifted[1].y - lifted[0].y).toBeLessThan(bounds[3].rect.y - bounds[1].rect.y);
      expect(readDocument()).toBe(original);

      editor.commands.run(HandleDocBlockGestureCommand, {
        phase: DocBlockGesturePhase.End, pointer: pointerAt(bounds[0].rect.y + 1),
      });
      expect(readDocument()).toEqual([original[1], original[3], original[0], original[2], original[4]]);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections)
        .toMatchObject([{ type: DocSelectionType.Block, from: 0, to: 2 }]);
      editor.commands.run(UndoDocCommand, undefined);
      expect(readDocument()).toEqual(original);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections).toEqual(selections);
    } finally {
      editor.destroy();
    }
  });

  it('rejects direct Doc viewport writes without leaving partial state', () => {
    let editorContainer: Container | null = null;
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        ...createDefaultDocAdapters(),
        registerEnvironment: (value) => {
          editorContainer = value;
        },
      },
    });
    try {
      const viewport = editorContainer!.resolve<DocViewportEnvironment>(DocViewportEnvironment.symbol);
      const before = viewport.getViewport();
      Object.assign(viewport, {
        commands: { isExecuting: () => true },
        currentViewport: { width: 1, height: 1 },
      });
      expect(() => viewport.applyViewportResize({ width: 400, height: 240 })).toThrow('editor.commands.run');
      expect(viewport.getViewport()).toEqual(before);
      viewport.getViewport().width = 1;
      viewport.getContentRect().width = 1;
      expect(viewport.getViewport()).toEqual(before);
      expect(viewport.getContentRect().width).toBe(before.width);
      editor.commands.run(ResizeDocViewportCommand, { width: 400, height: 240 });
      expect(viewport.getViewport()).toEqual({ width: 400, height: 240 });
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      style: {},
      font: '16px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
    },
    { style: { fontSize: 28, fontFamily: 'Georgia', bold: true, italic: true }, font: 'italic bold 28px Georgia' },
  ])('paints IME composition using its measured insertion font ($font)', async ({ style, font }) => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 180 },
      paragraphs: [],
      document: createRichParagraph(['中文', style]),
    });
    try {
      setCollapsedDocSelection(editor.commands, 0, 2);
      editor.commands.run(SetDocCompositionCommand, { text: 'pinyin', caretOffset: 3 });
      await nextAnimationFrame();
      const assertCompositionFont = () => {
        let activeFont: unknown;
        const fonts: unknown[] = [];
        for (const call of renderContext.calls) {
          if (call.name === 'setFont') activeFont = call.args[0];
          if ((call.name === 'fillText' || call.name === 'measureText') && call.args[0] === 'pinyin')
            fonts.push(activeFont);
        }
        expect(fonts.length).toBeGreaterThan(0);
        expect([...new Set(fonts)]).toEqual([font]);
      };
      assertCompositionFont();
      renderContext.calls.length = 0;
      setCollapsedDocSelection(editor.commands, 0, 1);
      await nextAnimationFrame();
      assertCompositionFont();
    } finally {
      editor.destroy();
    }
  });

  it('routes IME composition updates through document commands', () => {
    const commandEvents: string[] = [];
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    editor.commands.subscribe(function recordCompletedDocCompositionCommand(event): void {
      if (event.phase === CommandExecutionPhase.Completed) commandEvents.push(event.id);
    });

    editor.commands.run(SetDocCompositionCommand, { text: '\u62fc', caretOffset: 1 });
    editor.commands.run(ClearDocCompositionCommand, void 0);

    expect(commandEvents).toEqual(expect.arrayContaining([SetDocCompositionCommand.id, ClearDocCompositionCommand.id]));

    editor.destroy();
  });

  it('applies the host document font through ConfigEngine defaults', () => {
    const renderContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      fontSize: 13,
      fontFamily: 'Test Sans',
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return renderContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(renderContext.calls).toContainEqual({ name: 'setFont', args: ['13px Test Sans'] });

    editor.destroy();
  });

  it('assembles document event and hit-test runtime layers', () => {
    let runtimeEventEngine!: EventEngine<NodeProperties>;
    let runtimeEventRegistrar!: EventRegistrar;

    @Injectable()
    class EventProbeView extends DocView {
      public static readonly symbol = Symbol.for('EventProbeView');

      public constructor() {
        super(new PluginKey('EventProbeView'));
      }

      public initialize(context: DocViewRuntimeContext): void {
        runtimeEventEngine = context.runtime.extensions.require(DocViewCapability.Events).engine;
        runtimeEventRegistrar = context.runtime.extensions.require(DocViewCapability.Events).registrar;
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new HeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
      viewExtensions: [EventProbeView],
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const eventEngine = container.resolve<EventEngine<NodeProperties>>(EventEngine.symbol);
    const eventRegistrar = container.resolve<EventRegistrar>(EventRegistrar.symbol);
    const hitRenderStrategy = container.resolve<HitRenderStrategy<NodeProperties>>(HitRenderStrategy.symbol);

    expect(core.eventEngine).toBe(eventEngine);
    expect(eventEngine.hitRenderStrategy).toBe(hitRenderStrategy);
    expect(runtimeEventEngine).toBe(eventEngine);
    expect(runtimeEventRegistrar).toBe(eventRegistrar);

    editor.destroy();
  });

  it('normalizes Doc pointer events once and lets an injected feature claim them before selection', () => {
    const input = new EventTarget();
    const attached = jest.spyOn(input, 'addEventListener');
    const eventContext = new EventfulDocRenderContext();
    const probe = new PluginKey('PointerProbeView');
    const handle = jest.fn((_input: PointerInput) => true);
    const hit = jest.fn(() => 'probe');

    @Injectable()
    class PointerProbeView extends DocView {
      public static readonly symbol = Symbol.for('PointerProbeView');
      #stopTarget?: () => void;
      #stopInput?: () => void;

      public constructor() {
        super(probe);
      }

      public start({ container }: DocViewSetupContext): void {
        const pointer = container.resolve<PointerPlugin>(PointerPlugin.symbol);
        const key = this.key.key;
        this.#stopTarget = pointer.register({ key, priority: 300, hit });
        this.#stopInput = pointer.registerInput({
          key, priority: 300, kind: ['down', 'move', 'up', 'click', 'dblclick', 'leave'], handle,
        });
      }

      public destroyView(): void {
        this.#stopInput?.();
        this.#stopTarget?.();
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        ...createDefaultDocAdapters((value) => { container = value; }),
        platform: createDocPointerPlatform(input, { x: 57, y: 91 }),
        createRenderContext: () => eventContext,
        eventRegistrar: MouseDownDocEventRegistrar,
      },
      viewExtensions: [PointerProbeView],
    });

    const pointer = container.resolve<PointerPlugin>(PointerPlugin.symbol);
    const press = () => input.dispatchEvent(new MouseEvent('mousedown', {
      clientX: 64, clientY: 100, detail: 2, altKey: true, shiftKey: true, cancelable: true,
    }));
    try {
      expect(eventContext.listeners.size).toBe(0);
      for (const name of ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'mouseleave']) {
        expect(attached.mock.calls.filter(([type]) => type === name)).toHaveLength(1);
      }
      const before = editor.queries.run(ReadDocSelectionQuery, undefined);
      expect(press()).toBe(false);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(before);
      expect(handle).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'down', position: { x: 7, y: 9 }, clickCount: 2, shiftKey: true, altKey: true }),
        { key: probe.key, value: 'probe' },
      );
      hit.mockClear();
      input.dispatchEvent(new MouseEvent('mousemove', { clientX: 70, clientY: 110 }));
      expect(hit).toHaveBeenCalledTimes(1);
      expect(pointer.position).toEqual({ x: 13, y: 19 });
      for (const name of ['mouseup', 'click', 'dblclick', 'mouseleave']) input.dispatchEvent(new MouseEvent(name));
      expect(handle.mock.calls.map(([pointer]) => pointer.kind)).toEqual([
        'down', 'move', 'up', 'click', 'dblclick', 'leave',
      ]);
      expect(pointer.position).toBeUndefined();
    } finally {
      editor.destroy();
    }
    expect(press()).toBe(true);
    expect(handle).toHaveBeenCalledTimes(6);
  });

  it('refreshes standalone document content nodes for the visible SceneGraph slice', () => {
    const paragraphs = Array.from({ length: 40 }, (_, index) => `Paragraph ${index}`);
    const editor = createDocEditor({
      viewport: { width: 240, height: 90 },
      documentState: { document: createRichDocument(...paragraphs) },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new RecordingDocRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
    const sceneTree = container.resolve<Tree<PositionRect<HexColor>>>(Tree.symbol);
    const visibleNodes = sceneGraph.query(new PositionRect<HexColor>(0, 0, 240, 90));
    const allNodes = sceneGraph.query(new PositionRect<HexColor>(0, 0, 240, Number.MAX_SAFE_INTEGER));
    const blockNodes = allNodes.filter((node) => node.properties.renderRole === 'block');
    const visibleBlockNodes = visibleNodes.filter((node) => node.properties.renderRole === 'block');
    const visibleBlocks = new Set(visibleBlockNodes.map((node) => node.properties.blockIndex));
    const sceneBoundary = sceneTree.getBoundary();

    expect(sceneBoundary.width).toBe(240);
    expect(sceneBoundary.height).toBeGreaterThan(90);
    expect(blockNodes.length).toBeGreaterThan(0);
    expect(blockNodes.length).toBeLessThan(paragraphs.length);
    expect(sceneGraph.childKeys.length).toBeGreaterThanOrEqual(blockNodes.length);
    expect(visibleNodes.length).toBeGreaterThan(0);
    expect(visibleBlockNodes.every((node) => node.nodeKey === node.properties.blockId)).toBe(true);
    expect(visibleBlocks.size).toBeLessThan(paragraphs.length);

    editor.destroy();
  });

  it('does not materialize every document block during initial standalone render', () => {
    const visibleContext = new RecordingDocRenderContext();
    const paragraphs = Array.from({ length: 1000 }, (_, index) => `Paragraph ${index}`);
    const editor = createDocEditor({
      viewport: { width: 240, height: 90 },
      documentState: { document: createRichDocument(...paragraphs) },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
    const allNodes = sceneGraph.query(new PositionRect<HexColor>(0, 0, 240, Number.MAX_SAFE_INTEGER));
    const blockNodes = allNodes.filter((node) => node.properties.renderRole === 'block');
    const measureCalls = visibleContext.calls.filter((call) => call.name === 'measureText');

    expect(blockNodes.length).toBeGreaterThan(0);
    expect(blockNodes.length).toBeLessThan(50);
    expect(measureCalls.length).toBeLessThan(paragraphs.length);

    editor.destroy();
  });

  it('keeps materialized document blocks contiguous after lazy height measurement', () => {
    const paragraphs = Array.from({ length: 80 }, function createWrappedParagraph(_, index) {
      return `Paragraph ${index} abcdefghijklmnopqrstuvwxyz`;
    });
    const editor = createDocEditor({
      viewport: { width: 20, height: 60 },
      documentState: { document: createRichDocument(...paragraphs) },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
    const blockNodes = sceneGraph
      .query(new PositionRect<HexColor>(0, 0, 20, Number.MAX_SAFE_INTEGER))
      .filter(isDocBlockNode)
      .sort(compareDocBlockNodes);

    expect(blockNodes.length).toBeGreaterThan(1);
    for (let index = 1; index < blockNodes.length; index++) {
      const previous = blockNodes[index - 1];
      expect(blockNodes[index].y).toBeCloseTo(previous.y + previous.height);
    }

    editor.destroy();
  });

  it('uses cached scene pixels when standalone document scrolls', async () => {
    const visibleContext = new RecordingDocRenderContext();
    const paragraphs = Array.from({ length: 80 }, (_, index) => `Paragraph ${index}`);
    const editor = createDocEditor({
      viewport: { width: 240, height: 90 },
      documentState: { document: createRichDocument(...paragraphs) },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
    const querySpy = jest.spyOn(sceneGraph, 'query');
    const beforeScrollBlocks = sceneGraph
      .query(new PositionRect<HexColor>(0, 0, 240, Number.MAX_SAFE_INTEGER))
      .filter((node) => node.properties.renderRole === 'block');
    const beforeScrollBlocksByKey = new Map(beforeScrollBlocks.map((node) => [node.nodeKey, node]));
    const reconcilePluginNodesSpy = jest.spyOn(sceneGraph, 'reconcilePluginNodes');
    querySpy.mockClear();
    reconcilePluginNodesSpy.mockClear();
    visibleContext.calls.length = 0;

    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 48 });
    await nextAnimationFrame();

    const exposedStripQuery = querySpy.mock.calls
      .map((call) => call[0])
      .find(
        (rect) =>
          rect.x <= 0 && rect.x + rect.width >= 240 && rect.y <= 90 && rect.y + rect.height >= 138 && rect.height < 90,
      );
    const visibleClears = visibleContext.calls.filter((call) => call.name === 'clearRect');
    const visibleCopies = visibleContext.calls.filter((call) => call.name === 'drawImage');
    const afterScrollBlocks = sceneGraph
      .query(new PositionRect<HexColor>(0, 0, 240, Number.MAX_SAFE_INTEGER))
      .filter((node) => node.properties.renderRole === 'block')
      .sort(compareDocBlockNodes);
    const retainedBlocks = afterScrollBlocks.filter((node) => beforeScrollBlocksByKey.get(node.nodeKey) === node);
    expect(exposedStripQuery).toBeDefined();
    expect(visibleClears).toEqual([
      { name: 'clearRect', args: [0, 0, 240, 90] },
      { name: 'clearRect', args: [0, 41, 240, 49] },
    ]);
    expect(visibleCopies).toHaveLength(1);
    expect(visibleCopies[0].args.slice(1)).toEqual([0, 0, 240, 90, 0, 48, 240, 90]);
    expect(reconcilePluginNodesSpy).toHaveBeenCalledWith(DocContentViewKey.key, expect.any(Array), {
      markDirty: false,
      retainExisting: true,
      updateRetainedGeometry: true,
      replaceRetainedGeometryChanged: true,
    });
    expect(retainedBlocks.length).toBeGreaterThan(0);
    expect(afterScrollBlocks.length).toBeLessThan(paragraphs.length);

    editor.destroy();
  });

  it('exposes block layout shifts after a paragraph height change', () => {
    const visibleContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 10, height: 120 },
      documentState: { document: createRichDocument('abc', 'second', 'third') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    visibleContext.calls.length = 0;

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 3 },
        head: { path: [0, 0], offset: 3 },
      }),
    });
    editor.commands.run(RenderDocViewportCommand, undefined);
    editor.commands.run(InsertDocTextCommand, { text: ' defghijklmnopqrstuvwxyz defghijklmnopqrstuvwxyz' });

    const diff = core.getDocRenderLayoutState()?.blockLayoutDiff;
    expect(diff?.getChangedEntries().map((entry) => entry.current?.index ?? entry.previous?.index)).toContain(0);
    expect(diff?.getShiftedEntries().map((entry) => entry.index)).toEqual(expect.arrayContaining([1, 2]));
    expect(diff?.getReusableRasterCopies().map((copy) => copy.index)).toEqual(expect.arrayContaining([1, 2]));
    editor.commands.run(RenderDocViewportCommand, undefined);
    expect(visibleContext.calls.filter((call) => call.name === 'drawImage')).not.toEqual([]);

    editor.destroy();
  });

  it('reuses the prepared document layout when standalone document scrolls', async () => {
    const editor = createDocEditor({
      viewport: { width: 240, height: 90 },
      documentState: {
        document: createRichDocument(...Array.from({ length: 80 }, (_, index) => `Paragraph ${index}`)),
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const prepareLayoutSpy = jest.spyOn(core, 'prepareEditorRenderLayout');
    prepareLayoutSpy.mockClear();

    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 48 });
    await nextAnimationFrame();

    expect(prepareLayoutSpy).not.toHaveBeenCalled();

    editor.destroy();
    prepareLayoutSpy.mockRestore();
  });

  it('shares scroll geometry across cached windows and refreshes navigation line ranges', async () => {
    const paragraphs = Array.from({ length: 500 }, (_, index) => 'Paragraph ' + index);
    const { editor } = createRecordingDocEditor({ viewport: { width: 240, height: 90 }, paragraphs });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const read = () => core.getDocRenderLayoutState()!;
    const pages = jest.spyOn(DocPageMap, 'fromLayoutCache');
    const compare = jest.spyOn(DocBlockLayoutDiff, 'compare');
    const scroll = async (y: number) => {
      editor.commands.run(ScrollDocViewportToCommand, { x: 0, y });
      await nextAnimationFrame();
      return read();
    };
    try {
      const initial = read();
      const nearby = await scroll(12);
      expect(nearby.scroll.y).toBe(12);
      expect(nearby.layoutCache).toBe(initial.layoutCache);
      expect(nearby.blockLayoutDiff.hasChanges()).toBe(false);
      expect(pages).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();

      const distant = await scroll(900);
      expect(pages).toHaveBeenCalled();
      expect(compare).toHaveBeenCalled();
      pages.mockClear();
      compare.mockClear();
      const back = await scroll(0);
      expect(pages).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();
      expect(back.layoutCache.snapshot).toEqual(initial.layoutCache.snapshot);
      const last = distant.visibleBlocks.at(-1)!;
      expect(last.lineEnd).toBeGreaterThan(0);
      expect(back.layoutCache.getBlockById(last.id)?.lineEnd).toBe(0);
      expect(back.layoutCache.blocks[last.index].rect).toBe(last.rect);
      expect(back.blockLayoutDiff.getEntry(last.id)?.status).toBe('unchanged');
      expect(back.blockLayoutDiff.entries).toHaveLength(paragraphs.length);
      expect(distant.layoutCache.getBlockByIndex(last.index)).toBe(last);
      const again = await scroll(900);
      expect(again.layoutCache.snapshot).toEqual(distant.layoutCache.snapshot);
      expect(again.layoutCache.getBlockById(last.id)).toEqual(last);
      expect(pages).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();
    } finally {
      pages.mockRestore();
      compare.mockRestore();
      editor.destroy();
    }
  });

  it('isolates retained geometry, queries and observation data through splits and undo', () => {
    const paragraphs = Array.from({ length: 2000 }, (_, i) => 'Paragraph ' + i);
    const { editor } = createRecordingDocEditor({ viewport: { width: 240, height: 90 }, paragraphs });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const read = () => core.getDocRenderLayoutState()!.layoutCache;
    const summary = () => editor.queries.run(ReadDocVirtualLayoutQuery, undefined)!;
    const listener = jest.fn(() => editor.commands.isExecuting());
    const stop = editor.observations.subscribe(DocVirtualLayoutObservation, listener);
    try {
      setCollapsedDocSelection(editor.commands, 0, 4);
      const initial = read();
      const before = summary();
      const last = initial.blockIndex!.metrics(1999);
      expect(Object.isFrozen(initial.blockIndex!.metrics(0)!.measurement!.lines[0].chars)).toBe(true);
      expect(Reflect.set(initial.blockIndex!.metrics(0)!, 'flowHeight', 0)).toBe(false);
      Reflect.set(before, 'totalBlocks', -1);
      expect(summary().totalBlocks).toBe(2000);
      editor.commands.run(SplitDocParagraphCommand, undefined);
      const split = read();
      expect(summary().totalBlocks).toBe(2001);
      const frame = core.getDocRenderLayoutState()!.blockRender!;
      expect(frame.frameMode).toBe(frame.rasterCopies.length ? 'block-copy' : 'full');
      expect(split.blockIndex!.metrics(2000)).toBe(last);
      expect(split.blockIndex!.metrics(2)).toBe(initial.blockIndex!.metrics(1));
      expect(split.snapshot.lines.some((line) => line.textNodePath[0] === 2)).toBe(true);
      expect(summary().cacheMisses).toBeLessThanOrEqual(2);
      expect(initial.blockIndex!.length).toBe(2000);
      expect(listener.mock.results.every((result) => result.value === false)).toBe(true);
      const observed = editor.observations.getSnapshot(DocVirtualLayoutObservation)!;
      Reflect.set(observed.timings, 'renderPrepareMs', -1);
      expect(summary().timings.renderPrepareMs).not.toBe(-1);
      editor.commands.run(UndoDocCommand, undefined);
      expect(read().snapshot).toEqual(initial.snapshot);
      expect(read().blockIndex!.metrics(1999)).toBe(last);
      expect(split.blockIndex!.length).toBe(2001);
    } finally {
      stop();
      editor.destroy();
    }
  });

  it('routes standalone document edits through plugin-owned render output', () => {
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    core.clearDocRenderRequests();

    editor.commands.run(InsertDocTextCommand, { text: '!' });
    editor.commands.run(SelectAllDocCommand, void 0);

    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('!Alpha');
    expect(core.getDocRenderRequests().map((request) => request.projectionKey?.key)).toEqual([undefined, undefined]);

    editor.destroy();
  });

  it('keeps standalone document data as rich-text nodes instead of plain text', () => {
    const editor = createDocEditor({
      viewport: { width: 360, height: 180 },
      documentState: {
        document: [
          DocNodeRegistry.create({
            type: ParagraphNode.nodeType,
            attrs: {},
            content: [
              {
                type: TextNode.nodeType,
                attrs: { textStyle: { color: '#0f766e' } },
                content: [],
                text: 'Rich',
              },
              {
                type: TextNode.nodeType,
                attrs: {},
                content: [],
                text: ' text',
              },
            ],
          }),
        ],
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new HeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Rich text');
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content).toEqual([
      {
        type: TextNode.nodeType,
        attrs: { textStyle: { color: '#0f766e' } },
        content: [],
        text: 'Rich',
      },
      {
        type: TextNode.nodeType,
        attrs: {},
        content: [],
        text: ' text',
      },
    ]);

    editor.commands.run(SelectAllDocCommand, void 0);

    const requestKeys = container
      .resolve<SearCoreDoc>(SearCoreDoc.symbol)
      .getDocRenderRequests()
      .slice(-2)
      .map((request) => request.projectionKey?.key);
    expect(requestKeys.at(-1)).toBeUndefined();

    editor.destroy();
  });

  it('renders inline text styles through document style plugins', () => {
    const renderContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 360, height: 180 },
      documentState: {
        document: [
          DocNodeRegistry.create({
            type: ParagraphNode.nodeType,
            attrs: {},
            content: [
              {
                type: TextNode.nodeType,
                attrs: { textStyle: { color: '#0f766e', fontFamily: 'Noto Sans' } },
                content: [],
                text: 'Styled',
              },
            ],
          }),
        ],
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return renderContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(renderContext.calls).toContainEqual({ name: 'setFillStyle', args: ['#0f766e'] });
    expect(renderContext.calls.some((call) => call.name === 'setFont' && call.args[0] === '16px Noto Sans')).toBe(true);
    editor.destroy();
  });

  it('assembles plugin-owned inline style mutations during document editor creation', () => {
    const SetHighlightCommand = defineDocCommand<{ readonly color: string | null }>('doc.test.setHighlight');

    @Injectable()
    class HighlightTextStylePlugin extends DocPlugin<null> {
      public readonly repaint = true;
      public readonly reflow = false;
      public static readonly symbol = Symbol.for('HighlightTextStylePlugin');
      #runtime: DocPluginSetupRuntime | null = null;

      public constructor() {
        super({ key: new PluginKey('HighlightTextStylePlugin'), state: null });
      }

      public registerInlineStyles(registry: RichTextInlineStyleRegistry): void {
        registry.register({
          key: 'text.highlight',
          mutations: [
            {
              styleKey: 'highlight',
              apply(input) {
                const nextAttrs = { ...input.attrs };
                const textStyle = updateInlineTextStyleAttrs(input.attrs['textStyle'], 'highlight', input.value);
                if (Object.keys(textStyle).length > 0) nextAttrs['textStyle'] = textStyle;
                else delete nextAttrs['textStyle'];
                return nextAttrs;
              },
            },
          ],
        });
      }

      public configure(context: DocPluginSetupContext): void {
        this.#runtime = context.runtime;
      }

      public registerCommands(commands: DocCommandBus): void {
        commands.register(SetHighlightCommand, (input) => this.#createSetHighlightCommand(input));
      }

      public registerState() {
        return { key: this.key, state: null };
      }

      public apply(): null {
        return null;
      }

      #createSetHighlightCommand(input: { readonly color: string | null }) {
        const runtime = this.#runtime;
        if (!runtime) throw new Error('HighlightTextStylePlugin is not configured.');
        const mutation = runtime.document.inlineStyles.requireMutation('highlight');
        return {
          id: SetHighlightCommand.id,
          execute(): DocCommandResult {
            const pipeline = new Pipeline(SetHighlightCommand.id);
            pipeline.addTransaction(
              SetHighlightCommand.id,
              runtime.document.input.createTransaction(
                (transaction, state) =>
                  transaction.setInlineTextStyle(
                    state.pendingDoc,
                    state.textRange,
                    'highlight',
                    input.color,
                    (attrs) => mutation.apply({ attrs, value: input.color }),
                  ),
              ),
            );
            return { pipeline };
          },
        };
      }
    }

    const editor = createDocEditor({
      viewport: { width: 360, height: 180 },
      documentState: { document: createRichDocument('Marked') },
      plugins: [HighlightTextStylePlugin],
      adapters: createDefaultDocAdapters((editorContainer) => {
        container = editorContainer;
      }),
    });

    editor.commands.run(SelectAllDocCommand, void 0);
    expect(editor.observations.getSnapshot(DocInlineStyleObservation)['highlight']).toEqual({
      enabled: true,
      active: false,
      value: null,
    });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const renderLayouts = container.resolve<DocRenderLayoutService>(DocRenderLayoutService.symbol);
    const virtualLayouts = container.resolve<DocVirtualLayoutStore>(DocVirtualLayoutStore.symbol);
    core.clearDocRenderRequests();
    editor.commands.run(SetHighlightCommand, { color: '#fde047' });

    const latestRequest = core.getDocRenderRequests().at(-1);
    const latestSummary = renderLayouts.getLatestVirtualLayoutSummary();
    const blockRender = core.getDocRenderLayoutState()?.blockRender;
    expect(() => renderLayouts.reset()).toThrow('editor.commands.run');
    expect(() => virtualLayouts.reset()).toThrow('editor.commands.run');
    expect(() => virtualLayouts.prepare({} as never)).toThrow('editor.commands.run');
    expect((virtualLayouts as unknown as Record<string, unknown>)['records']).toBeUndefined();
    expect(() => {
      (latestSummary!.timings as unknown as { renderPrepareMs: number }).renderPrepareMs = 999;
    }).toThrow();
    expect(renderLayouts.getLatestVirtualLayoutSummary()?.timings.renderPrepareMs).not.toBe(999);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { highlight: '#fde047' },
    });
    expect(latestRequest?.renderOperations?.map((operation) => operation.type)).toEqual([DocRenderOperationType.Repaint]);
    expect(latestSummary?.cacheMisses).toBe(0);
    expect(blockRender?.changedBlocks).toHaveLength(1);
    editor.destroy();
  });

  it('routes paragraph height changes to content plugin render output', () => {
    const editor = createDocEditor({
      viewport: { width: 10, height: 120 },
      documentState: { document: createRichDocument('abc', 'second', 'third') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    core.clearDocRenderRequests();

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 3 },
        head: { path: [0, 0], offset: 3 },
      }),
    });
    editor.commands.run(InsertDocTextCommand, { text: 'defghijklmnopqrstuvwxyz' });

    const request = core.getDocRenderRequests().at(-1);
    expect(request).toBeDefined();
    expect(request?.projectionKey).toBeUndefined();

    editor.destroy();
  });

  it('uses block raster copies when the first block grows and shifts following blocks', () => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 10, height: 120 },
      paragraphs: ['abc', 'second', 'third'],
    });
    const listener = jest.fn();
    const unsubscribe = editor.observations.subscribe(DocVirtualLayoutObservation, listener);
    try {
      renderContext.calls.length = 0;

      setCollapsedDocSelection(editor.commands, 0, 3);
      editor.commands.run(InsertDocTextCommand, { text: 'defghijklmnopqrstuvwxyz' });

      const blockRender = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender;
      expect(blockRender?.frameMode).toBe('block-copy');
      editor.commands.run(RenderDocViewportCommand, undefined);
      expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ blockRender }));
      expect(blockRender?.changedBlocks).toHaveLength(1);
      expect(blockRender?.shiftedBlocks.length).toBeGreaterThanOrEqual(2);
      expect(blockRender?.rasterCopies.length).toBeGreaterThan(0);
      expect(blockRender?.copiedPixelArea).toBeGreaterThan(0);
      expect(blockRender?.incrementalRenderCandidate).toMatchObject({
        copyCount: expect.any(Number),
        invalidRectCount: 1,
        copiedPixelArea: expect.any(Number),
        invalidPixelArea: expect.any(Number),
        copiedAreaRatio: expect.any(Number),
        invalidAreaRatio: expect.any(Number),
      });
      expect(renderContext.calls.some((call) => call.name === 'drawImage')).toBe(true);
    } finally {
      unsubscribe();
      editor.destroy();
    }
  });

  it('replaces a retained block when an inline font changes without shifting block layout', () => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['first', 'second'],
    });
    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);
    const before = sceneGraph
      .query(new PositionRect<HexColor>(0, 0, 320, 120))
      .filter(isDocBlockNode)
      .find((node) => node.properties.blockIndex === 0);

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 5 },
      }),
    });
    renderContext.calls.length = 0;
    editor.commands.run(SetDocFontFamilyCommand, { fontFamily: 'Noto Sans' });

    const after = sceneGraph
      .query(new PositionRect<HexColor>(0, 0, 320, 120))
      .filter(isDocBlockNode)
      .find((node) => node.properties.blockIndex === 0);
    const blockRender = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender;
    expect(blockRender?.frameMode).toBe('full');
    expect(blockRender?.changedBlocks).toHaveLength(1);
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
    expect(renderContext.calls.some((call) => call.name === 'setFont' && call.args[0] === '16px Noto Sans')).toBe(true);

    editor.destroy();
  });

  it('applies an inline font size to the selected document text', () => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['first'],
    });

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 5 },
      }),
    });
    renderContext.calls.length = 0;
    editor.commands.run(SetDocFontFamilyCommand, { fontFamily: 'Noto Sans' });
    editor.commands.run(SetDocFontSizeCommand, { fontSize: 24 });

    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans', fontSize: 24 },
    });
    expect(renderContext.calls.some((call) => call.name === 'setFont' && call.args[0] === '24px Noto Sans')).toBe(true);

    editor.destroy();
  });

  it('applies and toggles bold on the selected document text', () => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 320, height: 120 },
      paragraphs: ['first'],
    });

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 5 },
      }),
    });
    renderContext.calls.length = 0;
    editor.commands.run(SetDocBoldCommand, { bold: true });

    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { bold: true },
    });
    expect(
      renderContext.calls.some(
        (call) => call.name === 'setFont' && typeof call.args[0] === 'string' && call.args[0].startsWith('bold 16px '),
      ),
    ).toBe(true);

    editor.commands.run(ToggleDocBoldCommand, void 0);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({});
    editor.destroy();
  });

  it('invalidates layout cache for reflow font-size operations', () => {
    const renderContext = new FontAwareRecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 320, height: 120 },
      documentState: { document: createRichDocument('first', 'second') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return renderContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const initialBlock = core.getDocRenderLayoutState()?.layoutCache.getBlockByIndex(0);
    core.clearDocRenderRequests();

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 5 },
      }),
    });
    editor.commands.run(SetDocFontSizeCommand, { fontSize: 48 });

    const latestRequest = core.getDocRenderRequests().at(-1);
    const updatedBlock = core.getDocRenderLayoutState()?.layoutCache.getBlockByIndex(0);
    expect(initialBlock).toBeDefined();
    expect(latestRequest?.renderOperations?.map((operation) => operation.type)).toEqual([
      DocRenderOperationType.Reflow,
    ]);
    expect(updatedBlock?.flowHeight).toBeGreaterThan(initialBlock?.flowHeight ?? 0);

    const expandedHeight = updatedBlock?.flowHeight ?? 0;
    setCollapsedDocSelection(editor.commands, 0, 1);
    const afterClickBlock = core.getDocRenderLayoutState()?.layoutCache.getBlockByIndex(0);
    expect(afterClickBlock?.flowHeight).toBe(expandedHeight);
    const lastFillTextY = new Map<string, number>();
    for (const call of renderContext.calls) {
      if (call.name !== 'fillText') continue;
      const [text, , y] = call.args;
      if (typeof text === 'string' && typeof y === 'number') lastFillTextY.set(text, y);
    }
    expect(lastFillTextY.get('second')).toBeGreaterThan(lastFillTextY.get('first') ?? 0);
    editor.commands.run(RenderDocCommand, undefined);
    editor.commands.run(RenderDocViewportCommand, undefined);
    const afterExplicitRenderBlock = core.getDocRenderLayoutState()?.layoutCache.getBlockByIndex(0);
    expect(afterExplicitRenderBlock?.flowHeight).toBe(expandedHeight);

    editor.destroy();
  });

  it('uses line boxes to measure wrapped paragraphs with mixed font sizes', () => {
    const renderContext = new FontAwareRecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 84, height: 120 },
      documentState: {
        document: createRichParagraph(
          ['abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz'],
          ['BIG', { fontSize: 36 }],
        ),
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return renderContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const layoutState = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState();
    const block = layoutState?.layoutCache.getBlockByIndex(0);
    const snapshot = layoutState?.layoutCache.snapshot;
    expect(snapshot?.lines).toHaveLength(2);
    expect(block?.flowHeight).toBeCloseTo((16 + 36) * 1.15);

    editor.destroy();
  });

  it('keeps blocks before a middle height change out of the reusable raster copy set', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 10, height: 160 },
      paragraphs: ['first', 'mid', 'third', 'fourth'],
    });

    setCollapsedDocSelection(editor.commands, 1, 3);
    editor.commands.run(InsertDocTextCommand, { text: 'defghijklmnopqrstuvwxyz' });

    const blockRender = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender;
    expect(blockRender?.frameMode).toBe('block-copy');
    expect(blockRender?.changedBlocks).toHaveLength(1);
    expect(blockRender?.changedBlocks[0].y).toBeGreaterThan(0);
    expect(blockRender?.shiftedBlocks.every((rect) => rect.y > blockRender.changedBlocks[0].y)).toBe(true);

    editor.destroy();
  });

  it('uses upward block raster copies when a block shrinks', () => {
    const longParagraph = 'abcdefghijklmnopqrstuvwxyz';
    const { editor } = createRecordingDocEditor({
      viewport: { width: 10, height: 160 },
      paragraphs: [longParagraph, 'second', 'third'],
    });

    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 3 },
        head: { path: [0, 0], offset: longParagraph.length },
      }),
    });
    editor.commands.run(DeleteDocBackwardCommand, void 0);

    const blockRender = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender;
    expect(blockRender?.frameMode).toBe('block-copy');
    expect(blockRender?.rasterCopies.length).toBeGreaterThan(0);
    expect(blockRender?.rasterCopies[0].destination.y).toBeLessThan(blockRender?.rasterCopies[0].source.y ?? 0);

    editor.destroy();
  });

  it('falls back to a safe non-copy path when block structure is replaced', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 80, height: 120 },
      paragraphs: ['first', 'second'],
    });
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    core.clearDocRenderRequests();

    editor.commands.run(LoadDocumentCommand, { document: createRichDocument('inserted', 'first', 'second') });

    const latestRequest = core.getDocRenderRequests().at(-1);
    const blockRender = core.getDocRenderLayoutState()?.blockRender;
    expect(latestRequest?.renderOperations).not.toBeNull();
    expect(blockRender?.rasterCopies).toEqual([]);
    expect(blockRender?.copiedPixelArea).toBe(0);

    editor.destroy();
  });

  it('uses a full frame when caret reveal changes the viewport after a height edit', () => {
    const { editor } = createRecordingDocEditor({
      viewport: { width: 10, height: 36 },
      paragraphs: ['abc', ...Array.from({ length: 8 }, (_, index) => `block ${index}`)],
    });
    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 12 });

    setCollapsedDocSelection(editor.commands, 0, 3);
    editor.commands.run(InsertDocTextCommand, { text: 'defghijklmnopqrstuvwxyz' });

    const rasterCopies =
      container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender?.rasterCopies ?? [];
    expect(rasterCopies).toEqual([]);
    expect(container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender?.frameMode).toBe(
      'full',
    );
    expect(container.resolve<ScrollManager>(ScrollManager.symbol).getState().y).not.toBe(12);
    expect(
      rasterCopies.every((copy) => copy.destination.y >= 0 && copy.destination.y + copy.destination.height <= 36),
    ).toBe(true);

    editor.destroy();
  });

  it('uses configured incremental render policy limits to reject block raster copies', () => {
    const { editor, renderContext } = createRecordingDocEditor({
      viewport: { width: 10, height: 120 },
      paragraphs: ['abc', 'second', 'third'],
      incrementalRenderPolicyLimits: {
        maxCopiedAreaRatio: 1.5,
        maxInvalidAreaRatio: 1,
        maxCopyCount: 0,
        maxInvalidRectCount: 16,
      },
    });
    setCollapsedDocSelection(editor.commands, 0, 3);
    renderContext.calls.length = 0;
    editor.commands.run(InsertDocTextCommand, { text: ' defghijklmnopqrstuvwxyz defghijklmnopqrstuvwxyz' });

    const blockRender = container.resolve<SearCoreDoc>(SearCoreDoc.symbol).getDocRenderLayoutState()?.blockRender;
    expect(blockRender?.frameMode).toBe('full');
    expect(blockRender?.incrementalRenderAccepted).toBe(false);
    expect(blockRender?.incrementalRenderReason).toBe(IncrementalRenderDecisionReason.ExcessiveCopyCount);
    expect(blockRender?.incrementalRenderCandidate?.copyCount).toBeGreaterThan(0);
    expect(blockRender?.rasterCopies).toEqual([]);
    // Stationary frames may restore the clean viewport before drawing overlays;
    // the rejected layout-shift copies must never be executed.
    const copies = renderContext.calls.filter((call) => call.name === 'drawImage');
    for (const copy of copies) expect(copy.args.slice(1)).toEqual([0, 0, 10, 120, 0, 0, 10, 120]);

    editor.destroy();
  });

  it('updates document scroll boundaries from layout height and renders scroll outside document requests', async () => {
    const editor = createDocEditor({
      viewport: { width: 20, height: 24 },
      documentState: { document: createRichDocument('abcdefghijklmnopqrstuvwxyz', 'second wrapped paragraph') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });
    const scrollManager = container.resolve<ScrollManager>(ScrollManager.symbol);
    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);

    expect(scrollManager.getContentBoundary()[1]).toBeGreaterThan(0);

    core.clearDocRenderRequests();
    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 16 });
    await nextAnimationFrame();

    expect(scrollManager.getState().y).toBeGreaterThan(0);
    expect(core.getDocRenderRequests()).toEqual([]);

    editor.destroy();
  });

  it('resolves pointer positions in document coordinates after scrolling', () => {
    let interaction!: DocInteractionRuntime;

    @Injectable()
    class InteractionProbeView extends DocView {
      public static readonly symbol = Symbol.for('InteractionProbeView');

      public constructor() {
        super(new PluginKey('InteractionProbeView'));
      }

      public initialize(context: DocViewRuntimeContext): void {
        interaction = context.runtime.extensions.require(DocViewRuntimeCapability.Interaction);
      }
    }

    const editor = createDocEditor({
      viewport: { width: 20, height: 24 },
      documentState: { document: createRichDocument('abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
      viewExtensions: [InteractionProbeView],
    });
    const scrollManager = container.resolve<ScrollManager>(ScrollManager.symbol);

    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 14 });
    const cursor = interaction.resolveCursorFromPointer({
      kind: 'down',
      position: { x: 6, y: 8 },
    });
    expect(cursor).toEqual({ path: [0, 0], offset: 26 });

    editor.destroy();
  });

  it('runs selection refreshes through the unified document render path', () => {
    const visibleContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha', 'Beta') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const prepareLayoutSpy = jest.spyOn(DocRenderLayoutService.prototype, 'prepareRenderLayout');
    core.clearDocRenderRequests();
    visibleContext.calls.length = 0;

    editor.commands.run(SelectAllDocCommand, void 0);

    const requestKeys = core
      .getDocRenderRequests()
      .slice(-2)
      .map((request) => request.projectionKey?.key);
    expect(requestKeys.at(-1)).toBeUndefined();
    expect(core.getDocRenderLayoutState()?.visibleBlocks.length).toBeGreaterThan(0);
    expect(prepareLayoutSpy).not.toHaveBeenCalled();

    editor.destroy();
    prepareLayoutSpy.mockRestore();
  });

  it('runs caret refreshes through the unified document render path', () => {
    const visibleContext = new RecordingDocRenderContext();
    const hitRender = jest.spyOn(HitRenderStrategy.prototype, 'renderOnNextFrame');
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha', 'Beta') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    const core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    visibleContext.calls.length = 0;
    hitRender.mockClear();

    expect(() => core.requestDocRender(DocCaretViewKey)).toThrow('editor.commands.run');
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 0 },
      }),
    });

    expect(core.getDocRenderRequests().at(-1)?.projectionKey).toBeUndefined();
    expect(core.getDocRenderLayoutState()?.visibleBlocks.length).toBeGreaterThan(0);
    editor.commands.run(RenderDocViewportCommand, undefined);
    expect(visibleContext.calls.some((call) => call.name === 'fillText')).toBe(true);
    expect(hitRender).toHaveBeenCalled();

    editor.destroy();
    hitRender.mockRestore();
  });

  it('scroll-copy rendering uses the full host viewport so document margins scroll with content', async () => {
    const visibleContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 120, height: 80 },
      documentState: {
        document: createRichDocument(...Array.from({ length: 20 }, (_, index) => `Paragraph ${index}`)),
      },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return visibleContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
      contentRect() {
        return { x: 10, y: 20, width: 90, height: 40 };
      },
    });
    visibleContext.calls.length = 0;

    editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 24 });
    await nextAnimationFrame();

    expect(visibleContext.calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'drawImage',
          args: expect.arrayContaining([0, 0, 120, 80]),
        }),
      ]),
    );
    expect(
      visibleContext.calls.some(
        (call) => call.name === 'drawImage' && call.args.slice(1, 5).join(',') === '10,20,90,40',
      ),
    ).toBe(false);

    editor.destroy();
  });

  it('registers commands and render nodes returned by document plugins', () => {
    const commandInputs: string[] = [];
    const renderedBlockCounts: number[] = [];

    @Injectable()
    class RenderNodeView extends DocView {
      public static readonly symbol = Symbol.for('RenderNodeView');

      public constructor() {
        super(new PluginKey('RenderNodeView'));
      }

      public render(core: SearCoreDoc): Node<RichTextRenderNodeProperties>[] | null {
        const layout = core.getDocRenderLayoutState();
        if (!layout) return null;
        renderedBlockCounts.push(layout.visibleBlocks.length);
        return [
          new ViewportOverlayNode({
            nodeKey: `${this.key.key}:overlay`,
            rect: {
              x: layout.scroll.x,
              y: layout.scroll.y,
              width: layout.viewport.width,
              height: layout.viewport.height,
            },
            layers: [],
          }),
        ];
      }

      public registerCommands(commands: import('@searsuite/sear-assembly-commands').DocCommandBus): void {
        commands.register(PluginEchoCommand, (input: { readonly label: string }) => ({
          id: PluginEchoCommand.id,
          execute(): DocCommandResult {
            return {
              pipeline: new Pipeline(PluginEchoCommand.id).addLocalAction(
                PluginEchoCommand.id,
                function recordPluginEchoCommand(): void {
                  commandInputs.push(input.label);
                },
              ),
            };
          },
        }));
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RenderNodeView],
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(editor.commands.getRegisteredCommandIds()).toContain(PluginEchoCommand.id);
    editor.commands.run(PluginEchoCommand, { label: 'from-plugin' });

    expect(commandInputs).toEqual(['from-plugin']);
    expect(renderedBlockCounts).toContain(1);

    editor.destroy();
  });

  it('rolls back document command registrations when a plugin registers a duplicate command id', () => {
    @Injectable()
    class FirstCommandPlugin extends DocPlugin<null> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol.for('FirstCommandPlugin');

      public constructor() {
        super({ key: new PluginKey('FirstCommandPlugin'), state: null });
      }

      public apply(): null {
        return null;
      }

      public registerState() {
        return { key: this.key, state: null };
      }

      public registerCommands(commands: DocCommandBus): void {
        commands.register(PluginEchoCommand, createPluginEchoCommand);
      }
    }

    @Injectable()
    class DuplicateCommandPlugin extends DocPlugin<null> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol.for('DuplicateCommandPlugin');

      public constructor() {
        super({ key: new PluginKey('DuplicateCommandPlugin'), state: null });
      }

      public apply(): null {
        return null;
      }

      public registerState() {
        return { key: this.key, state: null };
      }

      public registerCommands(commands: DocCommandBus): void {
        commands.register(PluginEchoCommand, createPluginEchoCommand);
      }
    }

    expect(() =>
      createDocEditor({
        viewport: { width: 320, height: 180 },
        defaultPlugins: false,
        documentState: { document: createRichDocument('Alpha') },
        plugins: [FirstCommandPlugin, DuplicateCommandPlugin],
        adapters: {
          eventRegistrar: HeadlessEventRegistrar,
          platform: HeadlessPlatform,
          createRenderContext() {
            return new MeasuredHeadlessRenderContext();
          },
          textInput: HeadlessTextInput,
          keyboardRouter: HeadlessKeyboardRouter,
          pointerCapture: HeadlessPointerCapture,
          registerEnvironment(editorContainer: Container) {
            container = editorContainer;
            editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
          },
        },
      }),
    ).toThrow(`DocCommandBus already has a command registered for ${PluginEchoCommand.id}.`);

    expect(() => container.resolve<DocCommandBus>(DocCommandBus.symbol)).toThrow(
      'No binding found for identifier Symbol(DocCommandBus)',
    );
  });

  it('keeps visual priority independent of business registration', () => {
    createDocEditor({
      viewport: { width: 320, height: 180 },
      defaultPlugins: false,
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [DocContentView, DocDebugOverlayView],
      defaultViews: false,
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    }).destroy();

    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('runtime order will follow registration order'));
  });

  it('unregisters document plugin state, retained nodes, and event handlers', () => {
    const onMouseDown = jest.fn();
    let pluginKey = new PluginKey('RemovablePlugin');
    let core!: SearCoreDoc;
    const RemoveRemovablePluginCommand = defineDocCommand<void>('doc.test.removeRemovablePlugin');

    @Injectable()
    class RemovablePlugin extends DocPlugin<{ readonly value: number }> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol.for('RemovablePlugin');

      public constructor() {
        super({ key: pluginKey, state: { value: 0 } });
        pluginKey = this.key;
      }

      public apply(state: { readonly value: number }): { readonly value: number } {
        return state;
      }

      public registerState() {
        return { key: this.key, state: { value: 1 } };
      }
    }
    @Injectable()
    class RemovableView extends DocView {
      public static readonly symbol = Symbol('RemovableView');
      public constructor() {
        super(pluginKey);
      }
      public render(): Node<RichTextRenderNodeProperties> {
        return new ViewportOverlayNode({
          nodeKey: `${this.key.key}:overlay`,
          rect: { x: 0, y: 0, width: 10, height: 10 },
          layers: [],
        });
      }
      #release?: () => void;
      public start({ container }: DocViewSetupContext): void {
        this.#release = container.resolve<PointerPlugin>(PointerPlugin.symbol).registerInput({
          key: this.key.key, priority: 400, kind: 'down', handle: onMouseDown,
        });
      }
      public destroyView(): void {
        this.#release?.();
      }
      public registerCommands(commands: DocCommandBus): void {
        commands.register(RemoveRemovablePluginCommand, () => ({
          id: RemoveRemovablePluginCommand.id,
          execute(): DocCommandResult {
            return {
              pipeline: new Pipeline(RemoveRemovablePluginCommand.id).addLocalAction(
                RemoveRemovablePluginCommand.id,
                () => {
                  container.resolve<DocKernel>(DocKernel.symbol).unregisterPlugin(pluginKey);
                  core.getViewExtensions().unregister(pluginKey);
                },
              ),
            };
          },
        }));
      }
    }

    const input = new EventTarget();
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      defaultPlugins: false,
      documentState: { document: createRichDocument('Alpha') },
      plugins: [RemovablePlugin],
      viewExtensions: [RemovableView],
      adapters: {
        platform: createDocPointerPlatform(input),
        createRenderContext: () => new RecordingDocRenderContext(),
        eventRegistrar: MouseDownDocEventRegistrar,
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    core = container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
    const sceneGraph = container.resolve<SceneGraph<RichTextRenderNodeProperties>>(SceneGraph.symbol);

    expect(container.resolve<DocKernel>(DocKernel.symbol).getOwnerState(pluginKey)).toEqual({ value: 1 });
    expect(sceneGraph.childKeys).toContain(`${pluginKey.key}:overlay`);

    expect(() => container.resolve<DocKernel>(DocKernel.symbol).unregisterPlugin(pluginKey)).toThrow(
      'editor.commands.run',
    );
    input.dispatchEvent(new MouseEvent('mousedown'));
    expect(onMouseDown).toHaveBeenCalledTimes(1);
    onMouseDown.mockClear();
    editor.commands.run(RemoveRemovablePluginCommand, void 0);
    input.dispatchEvent(new MouseEvent('mousedown'));

    expect(container.resolve<DocKernel>(DocKernel.symbol).getOwnerState(pluginKey)).toBe(void 0);
    expect(sceneGraph.childKeys).not.toContain(`${pluginKey.key}:overlay`);
    expect(onMouseDown).not.toHaveBeenCalled();

    editor.destroy();
  });

  it('contributes text style, table, and history commands through document plugins', () => {
    const renderContext = new RecordingDocRenderContext();
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return renderContext;
        },
        textInput: HeadlessTextInput,
        keyboardRouter: RecordingDocKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(editor.commands.getRegisteredCommandIds()).toEqual(
      expect.arrayContaining([
        SetDocFontFamilyCommand.id,
        SetDocFontSizeCommand.id,
        SetDocBoldCommand.id,
        ToggleDocBoldCommand.id,
        SetDocItalicCommand.id,
        ToggleDocItalicCommand.id,
        SetDocUnderlineCommand.id,
        ToggleDocUnderlineCommand.id,
        SetDocStrikethroughCommand.id,
        ToggleDocStrikethroughCommand.id,
        InsertDocTableCommand.id,
        UndoDocCommand.id,
        RedoDocCommand.id,
      ]),
    );

    const executed = jest.spyOn(container!.resolve<DocKernel>(DocKernel.symbol), 'executePipeline');
    editor.commands.run(SelectAllDocCommand, void 0);
    executed.mockClear();
    const fontResult = editor.commands.run(SetDocFontFamilyCommand, { fontFamily: 'Noto Sans' });
    expect(fontResult).not.toHaveProperty('pipeline');
    expect(renderContext.calls.some((call) => call.name === 'setFont' && call.args[0] === '16px Noto Sans')).toBe(true);
    const fontTransaction = executed.mock.calls.flatMap(([pipeline]) => pipeline.steps)
      .find((step) => step.transaction)?.transaction;
    expect(fontTransaction?.operations).toEqual([
      {
        p: [0, 0, 'textStyle'],
        ua: { value: { fontFamily: 'Noto Sans' }, prev: void 0 },
      },
    ]);
    expect(fontTransaction?.getMeta('docInput.replaceDocument')).toBeUndefined();
    executed.mockRestore();
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans' },
    });

    recordedKeyboard?.dispatch({ key: 'z', ctrlKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({});
    recordedKeyboard?.dispatch({ key: 'y', ctrlKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans' },
    });

    editor.commands.run(SelectAllDocCommand, void 0);
    recordedKeyboard?.dispatch({ key: 'b', ctrlKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans', bold: true },
    });
    recordedKeyboard?.dispatch({ key: 'b', ctrlKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans' },
    });

    recordedKeyboard?.dispatch({ key: 'i', ctrlKey: true });
    recordedKeyboard?.dispatch({ key: 'u', ctrlKey: true });
    recordedKeyboard?.dispatch({ key: 'x', ctrlKey: true, shiftKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans', italic: true, underline: true, strikethrough: true },
    });
    recordedKeyboard?.dispatch({ key: 'i', ctrlKey: true });
    recordedKeyboard?.dispatch({ key: 'u', ctrlKey: true });
    recordedKeyboard?.dispatch({ key: 'x', ctrlKey: true, shiftKey: true });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0].attrs).toEqual({
      textStyle: { fontFamily: 'Noto Sans' },
    });

    editor.commands.run(InsertDocTableCommand, { rows: 2, columns: 3 });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[1].type).toBe(TableNode.nodeType);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[1].content).toHaveLength(2);

    editor.commands.run(InsertDocTextCommand, { text: '!' });
    expect(editor.queries.run(ReadDocTextQuery, undefined).startsWith('!')).toBe(true);
    editor.commands.run(UndoDocCommand, void 0);
    expect(editor.queries.run(ReadDocTextQuery, undefined).startsWith('!')).toBe(false);
    editor.commands.run(RedoDocCommand, void 0);
    expect(editor.queries.run(ReadDocTextQuery, undefined).startsWith('!')).toBe(true);

    editor.destroy();
  });

  it('allows default document feature plugins to be removed from one editor instance', () => {
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      defaultPlugins: false,
      documentState: { document: createRichDocument('Alpha') },
      adapters: {
        eventRegistrar: HeadlessEventRegistrar,
        platform: HeadlessPlatform,
        createRenderContext() {
          return new MeasuredHeadlessRenderContext();
        },
        textInput: HeadlessTextInput,
        keyboardRouter: HeadlessKeyboardRouter,
        pointerCapture: HeadlessPointerCapture,
        registerEnvironment(editorContainer: Container) {
          container = editorContainer;
          editorContainer.registerInstance(WebKeyboardRouter.eventTargetSymbol, new EventTarget());
        },
      },
    });

    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    expect(editor.commands.getRegisteredCommandIds()).not.toContain(InsertDocTextCommand.id);

    editor.destroy();
  });

  it('isolates two live document editors and destroys them independently', () => {
    let firstContainer: Container | undefined;
    let secondContainer: Container | undefined;
    const first = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('First') },
      adapters: createDefaultDocAdapters((editorContainer) => {
        firstContainer = editorContainer;
      }),
    });
    const second = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Second') },
      adapters: createDefaultDocAdapters((editorContainer) => {
        secondContainer = editorContainer;
      }),
    });

    expect(firstContainer).toBeDefined();
    expect(secondContainer).toBeDefined();
    expect(firstContainer).not.toBe(secondContainer);
    expect(firstContainer!.resolve(SearCoreDoc.symbol)).not.toBe(secondContainer!.resolve(SearCoreDoc.symbol));
    expect(firstContainer!.resolve(DocCommandBus.symbol)).not.toBe(secondContainer!.resolve(DocCommandBus.symbol));
    expect(firstContainer!.resolve(SessionStateRegistry.symbol)).not.toBe(
      secondContainer!.resolve(SessionStateRegistry.symbol),
    );
    expect(first.queries.run(ReadDocVirtualLayoutQuery, undefined)).not.toBeNull();
    expect(firstContainer!.resolve(DocRenderLayoutService.symbol)).not.toBe(
      secondContainer!.resolve(DocRenderLayoutService.symbol),
    );

    first.commands.run(InsertDocTextCommand, { text: '1' });
    expect(first.queries.run(ReadDocTextQuery, undefined)).toBe('1First');
    expect(second.queries.run(ReadDocTextQuery, undefined)).toBe('Second');

    first.destroy();
    expect(() => first.queries.run(ReadDocVirtualLayoutQuery, undefined)).toThrow('QueryRegistry has been destroyed.');
    second.commands.run(InsertDocTextCommand, { text: '2' });
    second.commands.run(RenderDocCommand, undefined);

    expect(second.queries.run(ReadDocTextQuery, undefined)).toBe('2Second');
    expect(second.commands.run(CaptureDocSessionStateCommand, void 0).sessionState['doc.history']).toBeDefined();
    second.destroy();
  });

  it('restores document and session state across remounts with undo and redo semantics intact', () => {
    let firstContainer: Container | undefined;
    const initialDocument = createRichDocument(...Array.from({ length: 40 }, (_, index) => `Paragraph ${index}`));
    const first = createDocEditor({
      viewport: { width: 120, height: 60 },
      documentState: { document: initialDocument },
      adapters: createDefaultDocAdapters((editorContainer) => {
        firstContainer = editorContainer;
      }),
    });

    setCollapsedDocSelection(first.commands, 2, 2);
    const beforeEdit = first.commands.run(ExportDocStateCommand, void 0).documentState;
    first.commands.run(InsertDocTextCommand, { text: '!' });
    first.commands.run(ScrollDocViewportToCommand, { x: 0, y: 24 });
    const documentState = first.commands.run(ExportDocStateCommand, void 0).documentState;
    const sessionState = first.commands.run(CaptureDocSessionStateCommand, void 0).sessionState;
    const capturedSelection = readSessionState(sessionState, DocSelectionSessionStateDefinition);
    const capturedViewport = readSessionState(sessionState, DocViewportSessionStateDefinition);
    first.destroy();

    const other = createDocEditor({
      viewport: { width: 120, height: 60 },
      documentState: { document: createRichDocument('Other') },
      adapters: createDefaultDocAdapters(),
    });
    expect(other.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({
      canUndo: false,
      canRedo: false,
    });
    other.destroy();

    const remounted = createDocEditor({
      viewport: { width: 120, height: 60 },
      documentState,
      sessionState,
      adapters: createDefaultDocAdapters(),
    });

    expect(remounted.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(documentState.document);
    expect(remounted.observations.getSnapshot(DocSelectionObservation)).toEqual(capturedSelection);
    expect(remounted.observations.getSnapshot(DocViewportObservation)).toEqual(capturedViewport);
    expect(remounted.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({
      canUndo: true,
      canRedo: false,
    });

    remounted.commands.run(UndoDocCommand, void 0);
    expect(remounted.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(beforeEdit.document);
    expect(remounted.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({
      canUndo: false,
      canRedo: true,
    });
    remounted.commands.run(RedoDocCommand, void 0);
    expect(remounted.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(documentState.document);
    remounted.destroy();
  });

  it('captures third-party session contributors, preserves unknown entries, and honors restore dependencies', () => {
    const earlyState = defineSessionState<{ readonly value: string }>('doc.test.session.early');
    const lateState = defineSessionState<{ readonly value: string }>('doc.test.session.late');
    const restoreOrder: string[] = [];

    @Injectable()
    class SessionContributorPlugin extends DocPlugin<null> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol.for('SessionContributorPlugin');
      #early = { value: 'default-early' };
      #late = { value: 'default-late' };

      public constructor() {
        super({ key: new PluginKey('SessionContributorPlugin'), state: null });
      }

      public registerSessionState(registry: SessionStateRegistry): void {
        registry.register(lateState, {
          restorePhase: SessionStateRestorePhase.BeforeInitialize,
          restoreAfter: [earlyState],
          capture: () => ({ ...this.#late }),
          restore: (state) => {
            this.#late = { ...state };
            restoreOrder.push('late');
          },
        });
        registry.register(earlyState, {
          restorePhase: SessionStateRestorePhase.BeforeInitialize,
          capture: () => ({ ...this.#early }),
          restore: (state) => {
            this.#early = { ...state };
            restoreOrder.push('early');
          },
        });
      }

      public registerState() {
        return { key: this.key, state: null };
      }

      public apply(): null {
        return null;
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      sessionState: {
        [lateState.id]: { value: 'restored-late' },
        [earlyState.id]: { value: 'restored-early' },
        'doc.test.session.unclaimed': { retained: true },
      },
      plugins: [SessionContributorPlugin],
      adapters: createDefaultDocAdapters(),
    });
    const captured = editor.commands.run(CaptureDocSessionStateCommand, void 0).sessionState;

    expect(restoreOrder).toEqual(['early', 'late']);
    expect(readSessionState(captured, earlyState)).toEqual({ value: 'restored-early' });
    expect(readSessionState(captured, lateState)).toEqual({ value: 'restored-late' });
    expect(captured['doc.test.session.unclaimed']).toEqual({ retained: true });
    editor.destroy();
  });

  it('records committed third-party document transactions and ignores failed pipelines', () => {
    @Injectable()
    class ThirdPartyMutationPlugin extends DocPlugin<null> {
      public readonly repaint = true;
      public readonly reflow = true;
      public static readonly symbol = Symbol.for('ThirdPartyMutationPlugin');
      #runtime: DocPluginSetupRuntime | null = null;

      public constructor() {
        super({ key: new PluginKey('ThirdPartyMutationPlugin'), state: null });
      }

      public configure(context: DocPluginSetupContext): void {
        this.#runtime = context.runtime;
      }

      public registerCommands(commands: DocCommandBus): void {
        commands.register(ThirdPartyInsertDocCommand, () => this.#createInsertCommand(false));
        commands.register(FailingThirdPartyInsertDocCommand, () => this.#createInsertCommand(true));
      }

      public registerState() {
        return { key: this.key, state: null };
      }

      public apply(): null {
        return null;
      }

      #createInsertCommand(failAfterStaging: boolean) {
        const runtime = this.#runtime;
        if (!runtime) throw new Error('ThirdPartyMutationPlugin is not configured.');
        const id = failAfterStaging ? FailingThirdPartyInsertDocCommand.id : ThirdPartyInsertDocCommand.id;
        return {
          id,
          execute(): DocCommandResult {
            const pipeline = new Pipeline(id);
            pipeline.addTransaction(id, runtime.document.input.createInputTransaction(failAfterStaging ? '?' : '!'));
            pipeline.addTransaction(id, runtime.document.input.createInputTransaction('>'));
            if (failAfterStaging) {
              pipeline.addLocalAction(`${id}:fail`, function failThirdPartyPipeline(): void {
                throw new Error('third-party pipeline failed');
              });
            }
            return { pipeline };
          },
        };
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      plugins: [ThirdPartyMutationPlugin],
      adapters: createDefaultDocAdapters(),
    });

    editor.commands.run(ThirdPartyInsertDocCommand, void 0);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('>!Alpha');
    expect(editor.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({
      canUndo: true,
      canRedo: false,
    });

    expect(() => editor.commands.run(FailingThirdPartyInsertDocCommand, void 0)).toThrow('third-party pipeline failed');
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('>!Alpha');
    expect(editor.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({
      canUndo: true,
      canRedo: false,
    });

    editor.commands.run(UndoDocCommand, void 0);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    expect(editor.observations.getSnapshot(DocHistoryStatusObservation)).toEqual({ canUndo: false, canRedo: true });
    expect(() => editor.commands.run(FailingThirdPartyInsertDocCommand, void 0)).toThrow('third-party pipeline failed');
    editor.commands.run(RedoDocCommand, void 0);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('>!Alpha');
    editor.destroy();
  });

  it('rejects retained Doc input state writes outside the owning command bus', () => {
    let input: DocEditingStatePlugin | null = null;
    let cursor: DocCursorManager | null = null;
    let history: DocHistoryPlugin | null = null;
    const retainedHistorySession = new SessionStateRegistry();
    @Injectable()
    class RetainedInputView extends DocView {
      public static readonly symbol = Symbol('RetainedInputView');
      public constructor() {
        super(new PluginKey('RetainedInputView'));
      }
      public configure(context: DocViewSetupContext): void {
        input = context.container.resolve<DocEditingStatePlugin>(DocEditingStatePlugin.symbol);
        cursor = context.container.resolve<DocCursorManager>(DocCursorManager.symbol);
        history = context.container.resolve<DocHistoryPlugin>(DocHistoryPlugin.symbol);
        history.registerSessionState(retainedHistorySession);
      }
    }
    const resetBypass = defineDocCommand<void>('test.resetDocSessionBypass');
    let unregisterResetBypass: (() => void) | undefined;
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainedInputView],
      adapters: createDefaultDocAdapters(),
      onCreated: ({ commands }) => {
        unregisterResetBypass = commands.register(resetBypass, () => ({
          id: resetBypass.id,
          execute: () => ({
            pipeline: new Pipeline(resetBypass.id).addLocalAction(resetBypass.id, () => input!.resetSession([])),
          }),
        }));
      },
    });
    try {
      const retainedState = input!.session;
      expect(() => {
        (retainedState.pendingDoc[0]!.content[0] as TextNode).text = 'changed';
      }).toThrow();
      expect(() => {
        getPrimaryDocTextRange(retainedState.docSelection)!.anchor.offset = 4;
      }).toThrow();
      expect(() => input!.resetSession([])).toThrow('editor.commands.run');
      expect(() => input!.setLastSnapshot({ lines: [] })).toThrow('editor.commands.run');
      expect(() => input!.restoreSelection(retainedState.docSelection)).toThrow('editor.commands.run');
      expect('handleInput' in input!).toBe(false);
      expect(() => input!.setState(retainedState)).toThrow();
      expect((input as unknown as Record<string, unknown>)['replaceSessionState']).toBeUndefined();
      expect(() =>
        editor.commands.register(defineDocCommand<void>('test.lateDocCommand'), () => ({
          id: 'test.lateDocCommand',
          execute: () => ({ pipeline: new Pipeline('test.lateDocCommand') }),
        })),
      ).toThrow('editor.commands.run');
      expect(() => unregisterResetBypass!()).toThrow('editor.commands.run');
      expect(() => editor.commands.destroy()).toThrow('editor.commands.run');
      expect(() => editor.commands.run(resetBypass, void 0)).toThrow('RichDocOT transaction');
      editor.commands.run(RenderDocCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      const retainedLayout = input!.getLastSnapshot();
      expect(retainedLayout?.lines.length).toBeGreaterThan(0);
      expect(() => {
        retainedLayout!.lines[0].x = 999;
      }).toThrow();
      expect(() => {
        retainedLayout!.lines[0].textNodePath[0] = 99;
      }).toThrow();
      expect(() => cursor!.setCursor({ x: 5, y: 5, height: 10, visible: true })).toThrow('editor.commands.run');
      expect(() => cursor!.getSelectionRects().push({ x: 0, y: 0, width: 1, height: 1 })).toThrow();
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');

      const documentBeforeSelection = input!.session.pendingDoc;
      const historyListenerAuthority: boolean[] = [];
      history!.subscribe(() => {
        historyListenerAuthority.push(editor.commands.isExecuting());
        throw new Error('listener failed');
      });
      editor.commands.run(SetDocSelectionCommand, {
        selection: createDocTextSelectionState({
          anchor: { path: [0, 0], offset: 0 },
          head: { path: [0, 0], offset: 0 },
        }),
      });
      expect(input!.session.pendingDoc).toBe(documentBeforeSelection);
      editor.commands.run(InsertDocTextCommand, { text: '!' });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('!Alpha');
      expect(historyListenerAuthority).toContain(false);
      expect(() => {
        (input!.session.pendingDoc[0]!.content[0] as TextNode).text = 'changed';
      }).toThrow();
      expect(history!.getState()).toBeNull();
      expect(history!.getStatus().canUndo).toBe(true);
      expect(() => history!.initialize(undefined as never)).toThrow('already initialized');
      expect(() => history!.registerSessionState(new SessionStateRegistry())).toThrow('restoration is closed');
      retainedHistorySession.loadSnapshot({ 'doc.history': { undoStack: [], redoStack: [] } });
      expect(() => retainedHistorySession.restorePhase(SessionStateRestorePhase.BeforeInitialize)).toThrow(
        'restoration is closed',
      );
      Object.assign(history!, { runtime: { commands: { isExecuting: () => true } } });
      expect(() => history!.onTransactionCommitted(createTransaction(DocEditingStatePlugin.pluginKey))).toThrow(
        'editor.commands.run',
      );
      expect(history!.getStatus().canUndo).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained Doc Core snapshot loading outside the command bus', () => {
    let core: SearCoreDoc | null = null;
    @Injectable()
    class RetainedCoreView extends DocView {
      public static readonly symbol = Symbol('RetainedCoreView');
      public constructor() {
        super(new PluginKey('RetainedCoreView'));
      }
      public configure(context: DocViewSetupContext): void {
        core = context.container.resolve<SearCoreDoc>(SearCoreDoc.symbol);
      }
    }
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainedCoreView],
      adapters: createDefaultDocAdapters(),
    });
    try {
      const before = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect('loadSnapshot' in core!).toBe(false);
      expect('exportSnapshot' in core!).toBe(false);
      expect(() => core!.requestDocRender(DocCaretViewKey)).toThrow('editor.commands.run');
      expect(() => core!.setDocRenderLayoutState(null)).toThrow('editor.commands.run');
      expect(() => core!.destroy()).toThrow('editor owner');
      expect(() => {
        (core as unknown as { blockManager: unknown }).blockManager = {};
      }).toThrow();
      expect(() => {
        (core as unknown as { eventEngine: unknown }).eventEngine = {};
      }).toThrow();
      const retainedPlugin = core!.getViewExtensions().get(new PluginKey('RetainedCoreView'))!;
      expect(() => {
        (retainedPlugin as unknown as { render: unknown }).render = () => null;
      }).toThrow();
      expect(() => core!.blockManager.clear()).toThrow('editor.commands.run');
      expect(() => core!.blockManager.setBaseFont('20px sans-serif')).toThrow('editor.commands.run');
      expect((core as unknown as Record<string, unknown>)['document']).toBeUndefined();
      editor.commands.run(RenderDocCommand, undefined);
      editor.commands.run(RenderDocViewportCommand, undefined);
      const retainedLayout = core!.getDocRenderLayoutState();
      expect(retainedLayout).not.toBeNull();
      expect(() => {
        (retainedLayout!.viewport as { width: number }).width = 1;
      }).toThrow();
      expect(() => {
        retainedLayout!.layoutCache.snapshot.lines[0].x = 999;
      }).toThrow();
      expect(() => {
        (retainedLayout!.visibleBlocks as unknown[]).push({});
      }).toThrow();
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(before);
      const materialized = core!.materializeSnapshot(createRichDocument('Detached'));
      expect(JSON.parse(JSON.stringify(materialized))).toEqual(createRichDocument('Detached'));
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(before);
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained Doc caret state writes outside the owning command bus', () => {
    let caret: DocCaretState | null = null;
    @Injectable()
    class RetainedCaretView extends DocView {
      public static readonly symbol = Symbol('RetainedCaretView');
      public constructor() {
        super(new PluginKey('RetainedCaretView'));
      }
      public configure(context: DocViewSetupContext): void {
        caret = context.container.resolve<DocCaretState>(DocCaretState.symbol);
      }
    }
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainedCaretView],
      adapters: createDefaultDocAdapters(),
    });
    try {
      expect(caret!.isVisible()).toBe(true);
      expect(() => caret!.setVisible(false)).toThrow('editor.commands.run');
      expect(() => caret!.toggle()).toThrow('editor.commands.run');
      expect(() => caret!.reset()).toThrow('editor.commands.run');
      expect(caret!.isVisible()).toBe(true);
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained Doc composition writes outside the owning command bus', () => {
    let composition: DocCompositionManager | null = null;
    @Injectable()
    class RetainedCompositionView extends DocView {
      public static readonly symbol = Symbol('RetainedCompositionView');
      public constructor() {
        super(new PluginKey('RetainedCompositionView'));
      }
      public configure(context: DocViewSetupContext): void {
        composition = context.container.resolve<DocCompositionManager>(DocCompositionManager.symbol);
      }
    }
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainedCompositionView],
      adapters: createDefaultDocAdapters(),
    });
    try {
      expect(() => composition!.setText('bypass')).toThrow('editor.commands.run');
      expect(composition!.getText()).toBe('');
      editor.commands.run(SetDocCompositionCommand, { text: 'typed', caretOffset: 5 });
      expect(composition!.getText()).toBe('typed');
      expect(() => composition!.clear()).toThrow('editor.commands.run');
      expect(composition!.getText()).toBe('typed');
      editor.commands.run(ClearDocCompositionCommand, void 0);
      expect(composition!.getText()).toBe('');
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained Doc observation and capability registry writes', () => {
    const observation = defineStateObservation<number>('test.doc.registryGuard');
    const capability = defineDocRuntimeCapability<number>('test.doc.registryGuard');
    let extensions: DocPluginSetupContext['runtime']['extensions'] | null = null;
    @Injectable()
    class RetainedRegistriesPlugin extends DocPlugin<null> {
      public readonly repaint = false;
      public readonly reflow = false;
      public static readonly symbol = Symbol('RetainedRegistriesPlugin');
      public constructor() {
        super({ key: new PluginKey('RetainedRegistriesPlugin'), state: null });
      }
      public configure(context: DocPluginSetupContext): void {
        extensions = context.runtime.extensions;
      }
      public registerState() {
        return { key: this.key, state: null };
      }
      public apply(): null {
        return null;
      }
    }
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      plugins: [RetainedRegistriesPlugin],
      adapters: createDefaultDocAdapters(),
    });
    try {
      expect(() =>
        editor.observations.register(observation, {
          getSnapshot: () => 1,
          subscribe: () => () => void 0,
        }),
      ).toThrow('editor.commands.run');
      expect(() => extensions!.register(capability, 1)).toThrow('editor.commands.run');
      expect(() => editor.observations.destroy()).toThrow('editor.commands.run');
      expect(() => extensions!.destroy()).toThrow('editor.commands.run');
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    } finally {
      editor.destroy();
    }
  });

  it('rejects retained Doc input binding writes after editor startup', () => {
    let bindings: DocInputBindingRegistryCapability | undefined;
    let dispose: (() => void) | null = null;
    @Injectable()
    class RetainedInputBindingsView extends DocView {
      public static readonly symbol = Symbol('RetainedInputBindingsView');
      public constructor() {
        super(new PluginKey('RetainedInputBindingsView'));
      }
      public configure(context: DocViewSetupContext): void {
        bindings = context.runtime.extensions.get(DocViewRuntimeCapability.InputBindings);
        dispose = bindings!.registerTextHandlers({ onDelete: () => void 0 });
      }
    }
    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainedInputBindingsView],
      adapters: createDefaultDocAdapters(),
    });
    try {
      expect(() => bindings!.registerTextHandlers({ onDelete: () => void 0 })).toThrow('editor.commands.run');
      expect(() => dispose!()).toThrow('editor.commands.run');
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    } finally {
      editor.destroy();
    }
  });

  it('keeps Doc input listeners under editor lifecycle ownership', () => {
    let inputLifecycle: DocInputAdapterLifecycle | undefined;
    let viewportEnvironment: DocViewportEnvironment | undefined;
    let renderCoordinator: DocRenderCoordinator | undefined;
    let scrollManager: ScrollManager | undefined;
    let eventEngine: EventEngine<RichTextRenderNodeProperties> | undefined;

    @Injectable()
    class RetainInputLifecycleView extends DocView {
      public static readonly symbol = Symbol('RetainInputLifecycleView');
      public constructor() {
        super(new PluginKey('RetainInputLifecycleView'));
      }
      public configure(context: DocViewSetupContext): void {
        inputLifecycle = context.container.resolve<DocInputAdapterLifecycle>(DocInputAdapterLifecycle.symbol);
        viewportEnvironment = context.container.resolve<DocViewportEnvironment>(DocViewportEnvironment.symbol);
        renderCoordinator = context.container.resolve<DocRenderCoordinator>(DocRenderCoordinator.symbol);
        scrollManager = context.container.resolve<ScrollManager>(ScrollManager.symbol);
        eventEngine = context.container.resolve<EventEngine<RichTextRenderNodeProperties>>(EventEngine.symbol);
      }
    }

    const editor = createDocEditor({
      viewport: { width: 320, height: 180 },
      documentState: { document: createRichDocument('Alpha') },
      viewExtensions: [RetainInputLifecycleView],
      adapters: createDefaultDocAdapters(),
    });
    expect(() => inputLifecycle!.destroy()).toThrow('editor owner');
    expect(() => viewportEnvironment!.destroy()).toThrow('editor owner');
    expect(() => renderCoordinator!.destroy()).toThrow('editor owner');
    expect(() => scrollManager!.destroy()).toThrow('editor owner');
    expect(() => eventEngine!.off()).toThrow('editor.commands.run');
    expect(() => eventEngine!.destroy()).toThrow('editor owner');
    expect(() => renderCoordinator!.renderViewportScrollFrame()).toThrow('editor.commands.run');
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Alpha');
    editor.destroy();
    expect(() => inputLifecycle!.start()).toThrow('destroyed');
    expect(() => viewportEnvironment!.start()).toThrow('destroyed');
    expect(() => renderCoordinator!.bind()).toThrow('destroyed');
  });
});
