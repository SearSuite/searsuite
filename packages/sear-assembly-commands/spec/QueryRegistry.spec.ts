import { defineImmutableQuery, defineQuery } from '../src/QueryDefinition';
import { QueryRegistry } from '../src/QueryRegistry';

describe('immutable query projections', () => {
  it('retains immutable identity while ordinary queries still detach results', () => {
    const registry = new QueryRegistry();
    const state = Object.freeze({ nested: Object.freeze({ value: 1 }) });
    const immutable = defineImmutableQuery<void, typeof state>('immutable');
    const ordinary = defineQuery<void, typeof state>('ordinary');
    registry.register(immutable, () => state);
    registry.register(ordinary, () => state);
    expect(registry.run(immutable, undefined)).toBe(state);
    expect(registry.run(ordinary, undefined)).not.toBe(state);
  });

  it.each([
    { child: { value: 1 } },
    Object.freeze({ child: { value: 1 } }),
    Object.freeze({ child: Object.freeze(new Map()) }),
    Object.freeze({ child: Object.freeze(new Date()) }),
    Object.freeze({
      get child() {
        return {};
      },
    }),
  ])('rejects mutable projections instead of publishing write handles', (state) => {
    const registry = new QueryRegistry();
    const definition = defineImmutableQuery<void, unknown>('unsafe');
    registry.register(definition, () => state);
    expect(() => registry.run(definition, undefined)).toThrow();
  });
});
