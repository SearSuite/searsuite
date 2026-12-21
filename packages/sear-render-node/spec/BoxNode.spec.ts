import { BoxNode } from '../src/BoxNode';
import { FixBoxNode } from '../src/FixBoxNode';
import { type RenderContext } from '@searsuite/sear-render-context';
import { SearError } from '@searsuite/sear-foundation-error';
import { Container, Injectable } from '@searsuite/sear-foundation-di';

let container: Container;

@Injectable()
class FakeTree {
  add() {}
  remove() {}
  getBoundary() {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  updateBoundary() {}
}
@Injectable()
class FakeConfig {
  get() {
    return {};
  }
}
@Injectable()
class FakeDataStorage {
  get() {
    return null;
  }
}

describe('BoxNode', () => {
  beforeEach(() => {
    container = new Container();
    container.register(Symbol.for('Tree'), FakeTree);
    container.register(Symbol.for('ConfigEngine'), FakeConfig);
    container.register(Symbol.for('DataStorage'), FakeDataStorage);
  });

  it('clear throws NotImplemented error', () => {
    const node = new BoxNode({ x: 0, y: 0, width: 10, height: 10 }, {});
    expect(() => node.clear({} as any)).toThrow(SearError);
  });

  it('drawScene and drawHit are no-ops', () => {
    const node = new BoxNode({ x: 0, y: 0, width: 10, height: 10 }, {});
    expect(() => node.drawScene({} as any)).not.toThrow();
    expect(() => node.drawHit({} as any)).not.toThrow();
  });
});

it('paints owned box borders with one view-unit width at document zoom', () => {
  const context = {
    getViewScale: () => 2,
    save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(),
    setFillStyle: jest.fn(), fill: jest.fn(), stroke: jest.fn(),
  };
  const node = new FixBoxNode({ x: 10, y: 20, width: 30, height: 40 }, {
    fill: '#fff', stroke: '#ddd', strokeWidth: 1,
    borderWidthInViewUnits: true, borderEdges: { left: false, top: false },
  });
  node.drawScene(context as unknown as RenderContext);
  expect(context.rect.mock.calls).toEqual([
    [10, 20, 30, 40],
    [39.5, 20, 0.5, 40],
    [10, 59.5, 30, 0.5],
  ]);
  expect(context.setFillStyle.mock.calls).toEqual([['#fff'], ['#ddd']]);
  expect(context.stroke).not.toHaveBeenCalled();
});
