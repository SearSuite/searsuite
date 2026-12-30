import { ThemePlugin } from '../src/presentation/ThemePlugin';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';
import { SheetRowSizesFieldKey, SheetColumnSizesFieldKey } from '@searsuite/sear-domain-sheet';
import { PositionRect, Rect, type Point } from '@searsuite/sear-foundation-rect';
import { FixBoxNode, type Node } from '@searsuite/sear-render-node';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { type RenderContext } from '@searsuite/sear-render-context';
import { SheetSelectionView } from '../src/sheet/selection/SheetSelectionView';
import { SheetSelectionRenderSemantics } from '../src/sheet/selection/SheetSelectionRenderSemantics';

function renderSelection(active: Point, start: Point, end: Point, merge?: Rect) {
  const view = new SheetSelectionView(
    { readSelectionState: () => [new Rect([active, end]), new Rect([start, end])], getAdditionalSelections: () => [] } as never,
    {
      isMergedCell: (row: number, col: number) =>
        merge &&
        row >= merge.getPoint(0)[0] &&
        row <= merge.getPoint(1)[0] &&
        col >= merge.getPoint(0)[1] &&
        col <= merge.getPoint(1)[1]
          ? merge
          : undefined,
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    new ThemePlugin(),
  );
  const sizes = (step: number, count: number) => ({
    shape: [1, count],
    getDimensionLeftBoundaryByIndex: (index: number) => index * step,
    getDimensionRightBoundaryByIndex: (index: number) => (index + 1) * step,
  });
  const rows = sizes(24, 1048576);
  const columns = sizes(100, 16384);
  const nodes = view.render(
    {
      getDataEngine: () => ({
        getDataType: () => [new Rect([active, end]), new Rect([start, end])],
        readDataViewField: (_namespace: string, key: string) =>
          key === SheetRowSizesFieldKey ? rows : key === SheetColumnSizesFieldKey ? columns : null,
      }),
      renderEngine: {
        scrollManager: { getState: () => ({ x: 0, y: 0 }), getShape: () => [800, 600] },
        renderCoordinatorManager: {
          create: (_data: unknown, rect: Node<CellProperties>['positionRect'], properties: CellProperties) => ({
            render: () => new FixBoxNode(rect, properties),
          }),
        },
      },
    } as unknown as SearCoreSheet,
    { x: 50, y: 24 },
  );
  return {
    nodes,
    shades: nodes.filter((node) => node.properties.semanticRole === SheetSelectionRenderSemantics.shadeRole),
  };
}

function shadeAt(nodes: readonly Node<CellProperties>[], row: number, col: number): number {
  const x = 50 + (col + 0.5) * 100;
  const y = 24 + (row + 0.5) * 24;
  return nodes.filter((node) => x > node.x && x < node.x + node.width && y > node.y && y < node.y + node.height).length;
}

describe('Sheet selection shading', () => {
  it.each<Point>([
    [1, 1],
    [4, 4],
    [2, 3],
  ])('leaves active cell %j clear and shades every other selected cell once', (row, col) => {
    const { shades, nodes } = renderSelection([row, col], [1, 1], [4, 4]);
    for (let r = 0; r <= 5; r++) {
      for (let c = 0; c <= 5; c++) {
        const selected = r >= 1 && r <= 4 && c >= 1 && c <= 4 && (r !== row || c !== col);
        expect(shadeAt(shades, r, c)).toBe(selected ? 1 : 0);
      }
    }
    expect(
      nodes.filter((node) => node.properties.semanticRole === SheetSelectionRenderSemantics.outlineRole),
    ).toHaveLength(1);
    for (const shade of shades) {
      expect(shade.properties).toMatchObject({ fill: 'rgba(56, 110, 246, 0.12)', skipHit: true, isEdit: true });
      expect(shade.properties.overlayClipRect).toEqual({ x: 50, y: 24, width: 750, height: 576 });
    }
  });

  it('leaves the entire active merged cell clear even when the anchor is inside it', () => {
    const { shades } = renderSelection(
      [2, 2],
      [0, 0],
      [4, 4],
      new Rect([
        [1, 1],
        [2, 3],
      ]),
    );
    for (let row = 0; row <= 4; row++) {
      for (let col = 0; col <= 4; col++) {
        const insideMerge = row >= 1 && row <= 2 && col >= 1 && col <= 3;
        expect(shadeAt(shades, row, col)).toBe(insideMerge ? 0 : 1);
      }
    }
  });

  it('shades a selected merged cell when it is not the active cell', () => {
    const { shades } = renderSelection(
      [0, 0],
      [0, 0],
      [4, 4],
      new Rect([
        [1, 1],
        [2, 3],
      ]),
    );
    expect(shadeAt(shades, 0, 0)).toBe(0);
    for (let row = 1; row <= 2; row++) {
      for (let col = 1; col <= 3; col++) expect(shadeAt(shades, row, col)).toBe(1);
    }
  });

  it('keeps a single cell and a single merged cell unshaded', () => {
    expect(renderSelection([1, 1], [1, 1], [1, 1]).shades).toHaveLength(0);
    expect(
      renderSelection(
        [2, 2],
        [1, 1],
        [2, 3],
        new Rect([
          [1, 1],
          [2, 3],
        ]),
      ).shades,
    ).toHaveLength(0);
  });

  it('keeps the entire selection stroke within the range even when clipped to that range', () => {
    const { nodes } = renderSelection([1, 1], [1, 1], [1, 1]);
    const outline = nodes.find((node) => node.properties.semanticRole === SheetSelectionRenderSemantics.outlineRole)!;
    const { x, y, width, height } = outline.positionRect;
    const context = {
      save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(), clip: jest.fn(),
      setStrokeStyle: jest.fn(), setLineWidth: jest.fn(), stroke: jest.fn(),
    };
    outline.drawScene(context as unknown as RenderContext, new PositionRect(x, y, width, height));
    expect(outline.properties.strokeInside).toBe(true);
    expect(context.rect.mock.calls).toEqual([[x, y, width, height], [x + 1, y + 1, width - 2, height - 2]]);
    expect(context.setLineWidth).toHaveBeenCalledWith(2);
    expect(context.stroke).toHaveBeenCalledTimes(1);
  });

  it('uses a bounded number of shade nodes for a maximum-sheet selection', () => {
    const { shades, nodes } = renderSelection([500, 500], [0, 0], [1048575, 16383]);
    expect(shades).toHaveLength(4);
    expect(nodes).toHaveLength(5);
    expect(shadeAt(shades, 500, 500)).toBe(0);
    expect(shadeAt(shades, 1048575, 16383)).toBe(1);
  });
});
