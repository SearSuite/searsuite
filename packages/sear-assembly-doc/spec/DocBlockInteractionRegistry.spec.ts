import { defineDocCommand } from '@searsuite/sear-assembly-commands';
import { DocBlockInteractionRegistry } from '../src/blockInteraction/DocBlockInteractionRegistry';

const first = defineDocCommand<void>('doc.test.first');
const second = defineDocCommand<void>('doc.test.second');
const move = defineDocCommand<{ readonly boundary: number }>('doc.test.move');
const target = { index: 0, count: 2, node: { type: 'custom', attrs: {}, content: [] } };

test('composes node-owned actions and move commands without interpreting node types', () => {
  const registry = new DocBlockInteractionRegistry();
  registry.register({ nodeType: 'custom', actions: [{ command: first, label: 'First', isEnabled: ({ index }) => index > 0 }] });
  registry.register({ nodeType: 'custom', move, actions: [{ command: second, label: 'Second', destructive: true, isVisible: ({ count }) => count > 1 }] });
  expect(registry.read(target)).toEqual({
    actions: [{ commandId: first.id, label: 'First', enabled: false }, { commandId: second.id, label: 'Second', enabled: true, destructive: true }],
    moveCommandId: move.id,
  });
  expect(registry.read({ ...target, count: 1 })?.actions).toHaveLength(1);
  expect(registry.read({ ...target, node: { ...target.node, type: 'other' } })).toBeNull();
  expect(() => registry.register({ nodeType: 'custom', move })).toThrow();
  expect(() => registry.register({ nodeType: 'custom', actions: [{ command: first, label: 'Duplicate' }] })).toThrow();
  registry.seal();
  expect(() => registry.register({ nodeType: 'late', move })).toThrow();
});

test('exposes a multi-block move only when the node opts in', () => {
  const registry = new DocBlockInteractionRegistry();
  registry.register({ nodeType: 'single', move });
  registry.register({ nodeType: 'multiple', move, moveMultiple: true });
  expect(registry.readMove('single', false)).toBe(move.id);
  expect(registry.readMove('single', true)).toBeUndefined();
  expect(registry.readMove('multiple', true)).toBe(move.id);
  expect(registry.readMove('unregistered', false)).toBeUndefined();
});
