import { defineImmutableQuery, defineQuery } from '../src/QueryDefinition';
import { defineDocQuery } from '../src/DocQueryDefinition';
import { DocQueryRegistry } from '../src/DocQueryRegistry';
import { QueryRegistry } from '../src/QueryRegistry';
import { concatImmutableQueryArrays } from '../src/assertImmutableQueryResult';

it('preserves optional Doc query inputs and results across registration and reads', () => {
  const registry = new DocQueryRegistry();
  const query = defineDocQuery<number | undefined, string | undefined>('test.optional');
  registry.register(query, (value) => value?.toString());
  const result: string | undefined = registry.run(query, undefined);
  expect(result).toBeUndefined();
  expect(registry.run(query, 0)).toBe('0');
});

describe('immutable query projections', () => {
  it('validates chunks and preserves immutable element identities across projections', () => {
    const node = Object.freeze({ text: 'a' });
    const chunk = Object.freeze([node]);
    const result = concatImmutableQueryArrays([chunk, chunk]);
    expect(result[0]).toBe(node);
    expect(result[1]).toBe(node);
    expect(Object.isFrozen(result)).toBe(true);
    expect(() => concatImmutableQueryArrays([[node]])).toThrow();
    expect(() => concatImmutableQueryArrays([Object.freeze(new Array(2))])).toThrow();
    expect(() => concatImmutableQueryArrays([Object.freeze([{ nested: {} }])])).toThrow();
    expect(() => concatImmutableQueryArrays([Object.freeze([() => {}])])).toThrow();
    expect(() => concatImmutableQueryArrays([Object.freeze([Object.freeze(new Map())])])).toThrow();
    const accessor = Object.defineProperty([], '0', { get: () => node });
    expect(() => concatImmutableQueryArrays([Object.freeze(accessor)])).toThrow();
  });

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
