import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
import { DocCursorManager, SearCoreDoc } from '@searsuite/sear-assembly-core';
import { InsertDocTextCommand, SetDocSelectionCommand, UndoDocCommand } from '@searsuite/sear-assembly-doc';
import { CaptureDocSessionStateCommand, ExportDocStateCommand } from '@searsuite/sear-assembly-doc-kernel';
import { readSessionState } from '@searsuite/sear-assembly-plugin';
import { DocNodeRegistry, ParagraphNode, TextNode } from '@searsuite/sear-domain-doc';
import { Container } from '@searsuite/sear-foundation-di';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { HeadlessRenderContext, RenderContext } from '@searsuite/sear-render-context';
import { HeadlessEventRegistrar } from '@searsuite/sear-render-event-engine';
import {
  HeadlessKeyboardRouter,
  HeadlessPointerCapture,
  HeadlessTextInput,
  KeyboardRouter,
} from '@searsuite/sear-render-input';
import { ScrollManager, ZoomPlugin } from '@searsuite/sear-render-scroll';
import { createDocEditor, type DocSessionState } from '../src/doc/createDocEditor';
import { DocPointerCoordinateMapper } from '../src/doc/DocPointerCoordinateMapper';
import { DocViewportEnvironment } from '../src/doc/DocViewportEnvironment';
import { ResizeDocViewportCommand, ScrollDocViewportToCommand } from '../src/doc/DocViewportCommands';
import {
  DocZoomObservation,
  DocZoomSessionStateDefinition,
  ReadDocZoomQuery,
  SetDocZoomCommand,
} from '../src/doc/runtimePlugin/zoom/DocZoomCommands';
import { DocZoomView } from '../src/doc/runtimePlugin/zoom/DocZoomView';

class MeasuredContext extends HeadlessRenderContext {
  public override measureText(text: string) {
    return { width: text.length * 8, height: 16, fontAscent: 12, fontDescent: 4 };
  }
}

class OffsetPlatform extends NodePlatform {
  public override readViewOffset() {
    return { x: 17, y: 29 };
  }
}

function mount(sessionState?: DocSessionState, paragraphCount = 30) {
  let container!: Container;
  const positions: number[][] = [];
  class Input extends HeadlessTextInput {
    public override setPosition(x: number, y: number) {
      positions.push([x, y]);
    }
  }
  const editor = createDocEditor({
    viewport: { width: 240, height: 100 },
    contentRect: ({ width, height }) => ({ x: 10, y: 10, width: width - 20, height: height - 20 }),
    documentState: {
      document: Array.from({ length: paragraphCount }, (_, index) =>
        DocNodeRegistry.create({
          type: ParagraphNode.nodeType,
          attrs: { id: `zoom-${index}` },
          content: [{ type: TextNode.nodeType, attrs: {}, content: [], text: 'abcdefghij'.repeat(5) }],
        }),
      ),
    },
    ...(sessionState ? { sessionState } : {}),
    viewExtensions: [DocZoomView],
    adapters: {
      platform: OffsetPlatform,
      createRenderContext: () => new MeasuredContext(),
      eventRegistrar: HeadlessEventRegistrar,
      textInput: Input,
      keyboardRouter: HeadlessKeyboardRouter,
      pointerCapture: HeadlessPointerCapture,
      registerEnvironment: (value) => {
        container = value;
      },
    },
  });
  return {
    editor,
    positions,
    keyboard: () => container.resolve<HeadlessKeyboardRouter>(KeyboardRouter.symbol),
    core: container.resolve<SearCoreDoc>(SearCoreDoc.symbol),
    cursor: container.resolve<DocCursorManager>(DocCursorManager.symbol),
    viewport: container.resolve<DocViewportEnvironment>(DocViewportEnvironment.symbol),
    scroll: container.resolve<ScrollManager>(ScrollManager.symbol),
    zoom: container.resolve<ZoomPlugin>(ZoomPlugin.symbol),
    mapper: container.resolve<DocPointerCoordinateMapper>(DocPointerCoordinateMapper.symbol),
    contexts: [RenderContext.symbol, RenderContext.offScreenSymbol, RenderContext.hitSymbol].map((symbol) =>
      container.resolve<RenderContext>(symbol),
    ),
  };
}

describe('DocZoomView', () => {
  it('shares renderer scale, reflows text within the logical viewport, and supports keyboard bounds and reset', () => {
    const view = mount();
    try {
      const before = view.core.getDocRenderLayoutState()!;
      const lines = before.layoutCache.snapshot.lines.filter((line) => line.textNodePath[0] === 0);
      view.keyboard().dispatch({ key: '+', ctrlKey: true });
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(1.1);
      view.editor.commands.run(SetDocZoomCommand, 2);
      expect(view.contexts.map((context) => context.getViewScale())).toEqual([2, 2, 2]);
      expect(view.scroll.getShape()).toEqual([120, 50]);
      expect(view.viewport.getContentRect()).toEqual({ x: 10, y: 10, width: 100, height: 30 });
      expect(
        view.core.getDocRenderLayoutState()!.layoutCache.snapshot.lines.filter((line) => line.textNodePath[0] === 0).length,
      ).toBeGreaterThan(lines.length);
      expect(view.scroll.getContentBoundary()[0]).toBe(0);
      view.editor.commands.run(SetDocZoomCommand, 100);
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(2);
      view.editor.commands.run(SetDocZoomCommand, 0);
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(0.5);
      expect(view.viewport.getContentRect()).toEqual({ x: 10, y: 10, width: 460, height: 180 });
      expect(
        view.core.getDocRenderLayoutState()!.layoutCache.snapshot.lines.filter((line) => line.textNodePath[0] === 0).length,
      ).toBeLessThan(lines.length);
      expect(view.scroll.getContentBoundary()[0]).toBe(0);
      view.keyboard().dispatch({ key: '-', ctrlKey: true });
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(0.5);
      view.keyboard().dispatch({ key: '0', ctrlKey: true });
      expect(view.scroll.getShape()).toEqual([240, 100]);
      expect(() => view.editor.commands.run(SetDocZoomCommand, NaN)).toThrow('finite');
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(1);
    } finally {
      view.editor.destroy();
    }
  });

  it('converts pointer and native input positions through zoom, root offset and scrolling', () => {
    const view = mount();
    try {
      view.editor.commands.run(SetDocZoomCommand, 2);
      view.editor.commands.run(ScrollDocViewportToCommand, { x: 20, y: 100 });
      const layout = view.core.getDocRenderLayoutState()!;
      const line = layout.layoutCache.snapshot.lines.find((value) => value.y > 100)!;
      const world = { x: layout.documentRect.x + line.x, y: layout.documentRect.y + line.y };
      const scroll = view.scroll.getState();
      const input = {
        kind: 'down' as const,
        position: { x: (world.x - scroll.x) * 2, y: (world.y - scroll.y) * 2 },
      };
      const position = view.mapper.resolveCursorFromPointer(input);
      const expected = view.core.resolveCursorFromPoint(line.x, line.y, layout.layoutCache.snapshot);
      expect(position).toEqual(expected);
      view.editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
      const current = view.cursor.getCursor()!;
      const currentScroll = view.scroll.getState();
      expect(view.positions.at(-1)).toEqual([
        17 + (current.x - currentScroll.x) * 2,
        29 + (current.y - currentScroll.y) * 2,
      ]);
    } finally {
      view.editor.destroy();
    }
  });

  it.each([30, 1000])('preserves the reading block through zoom reflow with %i paragraphs', async (paragraphCount) => {
    const view = mount(undefined, paragraphCount);
    try {
      const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
      view.editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: paragraphCount > 30 ? 8000 : 200 });
      await nextFrame();
      const centreBlock = () => {
        const layout = view.core.getDocRenderLayoutState()!;
        const y = view.scroll.getState().y + view.viewport.getViewport().height / 2 - layout.documentRect.y;
        return layout.layoutCache.blockIndex!.findIndexAt(y);
      };
      const readingBlock = centreBlock();
      view.editor.commands.run(SetDocZoomCommand, 2);
      await nextFrame();
      expect(centreBlock()).toBe(readingBlock);
      view.editor.commands.run(SetDocZoomCommand, 0.5);
      await nextFrame();
      expect(centreBlock()).toBe(readingBlock);
      view.editor.commands.run(SetDocZoomCommand, 2);
      await nextFrame();
      expect(centreBlock()).toBe(readingBlock);
      view.editor.commands.run(ResizeDocViewportCommand, { width: 320, height: 200 });
      expect(view.viewport.getViewport()).toEqual({ width: 160, height: 100 });
      expect(view.viewport.getContentRect()).toEqual({ x: 10, y: 10, width: 140, height: 80 });
      expect(view.scroll.getShape()).toEqual([160, 100]);
      expect(view.contexts.every((context) => context.getViewScale() === 2)).toBe(true);
    } finally {
      view.editor.destroy();
    }
  });

  it('restores zoom before scroll and keeps it out of document data and undo', () => {
    const view = mount();
    let sessionState: DocSessionState;
    try {
      const original = view.editor.commands.run(ExportDocStateCommand, undefined).documentState;
      view.editor.commands.run(SetDocZoomCommand, 2);
      expect(view.editor.commands.run(ExportDocStateCommand, undefined).documentState).toEqual(original);
      view.editor.commands.run(InsertDocTextCommand, { text: 'Z' });
      view.editor.commands.run(SetDocZoomCommand, 0.5);
      view.editor.commands.run(UndoDocCommand, undefined);
      expect(view.editor.commands.run(ExportDocStateCommand, undefined).documentState).toEqual(original);
      expect(view.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(0.5);
      view.editor.commands.run(ScrollDocViewportToCommand, { x: 0, y: 200 });
      sessionState = view.editor.commands.run(CaptureDocSessionStateCommand, undefined).sessionState;
      expect(readSessionState(sessionState, DocZoomSessionStateDefinition)).toBe(0.5);
    } finally {
      view.editor.destroy();
    }
    const restored = mount(sessionState!);
    try {
      expect(restored.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(0.5);
      expect(restored.scroll.getShape()).toEqual([480, 200]);
      expect(restored.scroll.getState().y).toBe(200);
    } finally {
      restored.editor.destroy();
    }
  });

  it('routes injected zoom gestures through the public Doc scale policy and observation', () => {
    const { editor, zoom } = mount();
    const committed: number[] = [];
    const release = editor.observations.subscribe(DocZoomObservation, (scale) => committed.push(scale));
    try {
      committed.length = 0;
      zoom.set(1.254);
      expect(editor.queries.run(ReadDocZoomQuery, undefined)).toBe(1.25);
      zoom.stepBy(1);
      zoom.reset();
      expect(committed).toEqual([1.25, 1.35, 1]);
    } finally {
      release();
      editor.destroy();
    }
    expect(() => zoom.stepBy(1)).not.toThrow();
  });

  it('publishes scale changes once and isolates editor instances', () => {
    const first = mount(),
      second = mount();
    try {
      const listener = jest.fn();
      const unsubscribe = first.editor.observations.subscribe(DocZoomObservation, listener);
      listener.mockClear();
      first.editor.commands.run(SetDocZoomCommand, 1.5);
      first.editor.commands.run(SetDocZoomCommand, 1.5);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(1.5);
      expect(second.editor.queries.run(ReadDocZoomQuery, undefined)).toBe(1);
      unsubscribe();
      first.editor.commands.run(SetDocZoomCommand, 1);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      first.editor.destroy();
      second.editor.destroy();
    }
  });
});
