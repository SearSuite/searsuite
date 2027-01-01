import { HeadlessRenderContext } from '@searsuite/sear-render-context';
import {
  CircleNode, DotGridNode, FixBoxNode, IconNode, RectOutlineNode, RenderNode, ViewportOverlayNode, drawRenderLayers,
  RetainedRenderLayer, type RenderLayerBuilder, type NodeProperties,
} from '../src';

const rect = { x: 2, y: 6, width: 50, height: 30 };

test('retains only visible nodes, respecting order, style and the entire input sequence', () => {
  const layer = new RetainedRenderLayer();
  const inputs = [1, 2];
  const build = jest.fn((nodeKey: string) => new CircleNode(1, 2, 3, { nodeKey }));
  const frame = (color: string) => layer.render(({ node, box }) => {
    box('surface', 0, 0, 120, 100, color);
    node('handle', inputs, build);
    box('empty', 0, 0, 0, 1, 'red');
  });
  const first = frame('white');
  expect(first).toHaveLength(2);
  expect(first.every((item) => item.properties.skipHit)).toBe(true);
  expect(frame('white')).toBe(first);
  expect(build).toHaveBeenCalledTimes(1);
  const recolored = frame('green');
  expect(recolored[0]).not.toBe(first[0]);
  expect(recolored[1]).toBe(first[1]);
  inputs.pop();
  const shorter = frame('green');
  expect(shorter[1]).not.toBe(first[1]);
  const reversed = layer.render(({ node, box }) => {
    node('handle', inputs, build);
    box('surface', 0, 0, 120, 100, 'green');
  });
  expect(reversed[0]).toBe(shorter[1]);
  expect(reversed[1]).toBe(shorter[0]);
  layer.render(() => {});
  expect(frame('white')[1]).not.toBe(shorter[1]);
  layer.clear();
  frame('white');
  expect(build).toHaveBeenCalledTimes(4);
});

test('rejects late and duplicate contributions without replacing the preceding frame on failure', () => {
  const layer = new RetainedRenderLayer();
  let previous!: RenderLayerBuilder;
  const project = (builder: RenderLayerBuilder) => {
    previous = builder;
    builder.box('box', 1, 1, 5, 5, 'white');
  };
  const first = layer.render(project);
  expect(() => previous.box('late', 1, 1, 5, 5, 'red')).toThrow(/closed/);
  expect(() => layer.render((builder) => {
    project(builder);
    project(builder);
  })).toThrow(/Duplicate/);
  expect(() => layer.render(({ node }) => {
    node('box', [], () => new CircleNode(2, 3, 1, { nodeKey: 'other' }));
  })).toThrow(/mismatch/);
  expect(layer.render(project)).toBe(first);
});

test('layers clip before translating, respect node clips and keep borrowed nodes out of the parent scene', () => {
  const context = new HeadlessRenderContext();
  const translate = jest.spyOn(context, 'translate');
  const clip = jest.spyOn(context, 'clip');
  const moving = new FixBoxNode<NodeProperties>(rect, { nodeKey: 'moving', overlayClipRect: rect, skipHit: true });
  const fixed = new CircleNode(8, 10, 3, { nodeKey: 'fixed', fill: '#fff' });
  const cell = jest.spyOn(moving, 'drawScene');
  const handle = jest.spyOn(fixed, 'drawScene');
  const overlay = new ViewportOverlayNode({
    nodeKey: 'table', rect, offset: { x: 5, y: -10 },
    layers: [
      { nodes: [moving], clip: rect, offset: { x: -12, y: 0 } },
      { nodes: [fixed] },
      { nodes: [moving], clip: { ...rect, width: 0 } },
    ],
  });
  expect(clip).not.toHaveBeenCalled();
  overlay.drawScene(context);
  expect(translate.mock.calls).toEqual([[5, -10], [-12, 0]]);
  expect(clip.mock.invocationCallOrder[0]).toBeLessThan(translate.mock.invocationCallOrder[1]);
  expect(clip).toHaveBeenCalledTimes(2);
  expect(cell).toHaveBeenCalledTimes(1);
  expect(cell.mock.invocationCallOrder[0]).toBeLessThan(handle.mock.invocationCallOrder[0]);
  expect(moving.positionRect).toMatchObject(rect);
  expect(moving.parentKey).toBeNull();
  expect([moving, fixed, overlay].every((node) => node.randomColorKey === null)).toBe(true);
});

test('resolves borrowed overlays after the content pass replaces their nodes', () => {
  const context = new HeadlessRenderContext();
  const first = new CircleNode(5, 5, 4, { fill: 'red' });
  const next = new CircleNode(5, 5, 4, { fill: 'blue' });
  const oldDraw = jest.spyOn(first, 'drawScene');
  const newDraw = jest.spyOn(next, 'drawScene');
  let current = first;
  const overlay = new ViewportOverlayNode({ nodeKey: 'header', rect, layers: () => [{ nodes: [current] }] });
  current = next;
  overlay.drawScene(context);
  expect(oldDraw).not.toHaveBeenCalled();
  expect(newDraw).toHaveBeenCalledTimes(1);
  current = first;
  overlay.drawScene(context);
  expect(oldDraw).toHaveBeenCalledTimes(1);
  expect(newDraw).toHaveBeenCalledTimes(1);
});

test('a failed layer restores its local transform and the enclosing viewport', () => {
  const context = new HeadlessRenderContext();
  const restore = jest.spyOn(context, 'restore');
  const node = new CircleNode(5, 5, 4, { fill: 'red' });
  jest.spyOn(context, 'fill').mockImplementation(() => { throw new Error('surface failed'); });
  const overlay = new ViewportOverlayNode({ nodeKey: 'test', rect, layers: [{ nodes: [node] }] });
  expect(() => overlay.drawScene(context)).toThrow('surface failed');
  expect(restore).toHaveBeenCalledTimes(3);
});

test('a dot grid batches rows, exact outlines share a stroke, and handle icons scale locally', () => {
  const context = new HeadlessRenderContext();
  const fill = jest.spyOn(context, 'fill');
  const stroke = jest.spyOn(context, 'stroke');
  const line = jest.spyOn(context, 'lineTo');
  const nodes = [
    new DotGridNode('dots', { ...rect, spacing: 10, radius: 1 }, '#bbb'),
    new RectOutlineNode(rect, [rect, rect], { stroke: 'red', strokeWidth: 0.5 }),
    new IconNode(rect, { paths: [[[0, 0], [4, 8]]], scale: 0.5, stroke: '#222' }),
  ];
  expect(nodes.every((node) => node instanceof RenderNode)).toBe(true);
  drawRenderLayers(context, [{ nodes }]);
  expect(fill).toHaveBeenCalledTimes(3);
  expect(stroke).toHaveBeenCalledTimes(2);
  expect(line).toHaveBeenLastCalledWith(4, 10);
});
