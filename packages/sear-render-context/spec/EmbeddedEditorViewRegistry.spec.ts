import { EmbeddedEditorViewRegistry, HeadlessRenderContext } from '../src';

describe('EmbeddedEditorViewRegistry', () => {
  it('registers and disposes resource factories independently and rejects duplicate ownership', () => {
    const mount = jest.fn(() => ({ prepare: jest.fn(), destroy: jest.fn() }));
    const factory = { type: 'doc', mount };
    const registry = new EmbeddedEditorViewRegistry();
    const removed = jest.fn();
    registry.subscribeRemovals(removed);
    const dispose = registry.register(factory);
    expect(registry.has('doc')).toBe(true);
    expect(() => registry.register(factory)).toThrow(/Duplicate/);
    const request = {
      reference: { type: 'doc', resourceId: 'd' },
      context: new HeadlessRenderContext(),
      viewport: { width: 100, height: 100 },
      ancestry: [],
    };
    registry.mount(request);
    expect(mount).toHaveBeenCalledWith({ ...request, ancestry: [request.reference] });
    dispose();
    expect(removed).toHaveBeenCalledWith('doc');
    expect(registry.has('doc')).toBe(false);
    expect(() => registry.mount(request)).toThrow(/No embedded editor view/);
    const nextDispose = registry.register(factory);
    dispose();
    expect(registry.has('doc')).toBe(true);
    nextDispose();
    expect(removed).toHaveBeenCalledTimes(2);
  });

  it('guards registration and disposal through the owning runtime after setup', () => {
    const registry = new EmbeddedEditorViewRegistry();
    const dispose = registry.register({ type: 'sheet', mount: jest.fn() });
    let writing = false;
    registry.enforceWriteBoundary(() => {
      if (!writing) throw new Error('command required');
    });
    expect(() => dispose()).toThrow(/command required/);
    expect(registry.has('sheet')).toBe(true);
    expect(() => registry.register({ type: 'doc', mount: jest.fn() })).toThrow(/command required/);
    writing = true;
    dispose();
    expect(registry.has('sheet')).toBe(false);
  });
});
