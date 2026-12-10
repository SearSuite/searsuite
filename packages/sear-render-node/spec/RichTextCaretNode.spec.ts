import { type RenderContext } from '@searsuite/sear-render-context';
import { RichTextCaretNode } from '../src/RichTextCaretNode';

describe('RichTextCaretNode measured geometry', () => {
  it('paints the supplied caret height independently of the ambient drawing font', () => {
    const context = {
      save: jest.fn(),
      restore: jest.fn(),
      translate: jest.fn(),
      setTransform: jest.fn(),
      setStrokeStyle: jest.fn(),
      setLineWidth: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      measureText: jest.fn(() => ({ fontAscent: 14, fontDescent: 4 })),
    };
    const node = new RichTextCaretNode({
      nodeKey: 'large-caret',
      rect: { x: 0, y: 0, width: 300, height: 200 },
      caret: { x: 30, y: 100, height: 80, visible: true },
      viewportOverlay: true,
    });
    node.drawScene(context as unknown as RenderContext);
    expect(context.moveTo).toHaveBeenCalledWith(30, 36);
    expect(context.lineTo).toHaveBeenCalledWith(30, 116);
    expect(context.measureText).not.toHaveBeenCalled();
    new RichTextCaretNode({
      nodeKey: 'spaced-caret',
      rect: { x: 0, y: 0, width: 300, height: 300 },
      caret: { x: 30, y: 100, height: 200, ascent: 56, descent: 16, visible: true },
      viewportOverlay: true,
    }).drawScene(context as unknown as RenderContext);
    expect(context.moveTo).toHaveBeenLastCalledWith(30, 44);
    expect(context.lineTo).toHaveBeenLastCalledWith(30, 116);
  });
});
