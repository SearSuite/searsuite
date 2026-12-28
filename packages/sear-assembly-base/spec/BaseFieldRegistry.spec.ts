import { BaseFieldRegistry, baseFieldPlugins } from '../src';
import { builtinBaseFields } from '@searsuite/sear-domain-base';
import { Container, Scope } from '@searsuite/sear-foundation-di';

test('stored field plugins contribute the standalone schema through isolated editor registrations', () => {
  const container = new Container();
  container.register(BaseFieldRegistry.symbol, BaseFieldRegistry, Scope.Singleton);
  const fields = container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol);
  try {
    for (const plugin of baseFieldPlugins) plugin.registerServices?.({ container });
    for (const definition of Object.values(builtinBaseFields)) {
      if (definition.type === 'formula') continue;
      const field = fields.get(definition.type);
      expect(Boolean(field.accepts)).toBe(Boolean(definition.accepts));
      expect(Boolean(field.validate)).toBe(Boolean(definition.validate));
      expect(Object.isFrozen(field)).toBe(true);
    }
    expect(fields.lookup('formula')).toBeUndefined();
    fields.seal();
    expect(() => fields.register(builtinBaseFields.formula)).toThrow(/closed/);
  } finally {
    container.reset();
  }
});

test('ambiguous field ownership is rejected during composition', () => {
  const container = new Container();
  container.register(BaseFieldRegistry.symbol, BaseFieldRegistry, Scope.Singleton);
  const fields = container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol);
  fields.register(builtinBaseFields.text);
  expect(() => fields.register(builtinBaseFields.text)).toThrow(/Duplicate/);
  expect(() => fields.register({ ...builtinBaseFields.number, expression: () => '=1' })).toThrow(/read-only/);
  fields.register(builtinBaseFields.number);
  expect(fields.get('number').accepts?.({ name: 'Number', type: 'number' }, 1)).toBe(true);
  expect(fields.get('number').accepts?.({ name: 'Number', type: 'number' }, '1')).toBe(false);
  container.reset();
});
