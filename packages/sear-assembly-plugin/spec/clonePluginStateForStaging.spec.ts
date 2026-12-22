import { adoptCommittedPluginState, clonePluginStateForStaging } from '../src';

describe('shared plugin state staging', () => {
  it('copies frozen nested values without materializing sparse array holes', () => {
    const items = new Array<{ count: number }>(4);
    items[2] = { count: 1 };
    const committed = adoptCommittedPluginState({ items });
    const staged = clonePluginStateForStaging(committed);
    expect(staged.items).toHaveLength(4);
    expect(0 in staged.items).toBe(false);
    expect(3 in staged.items).toBe(false);
    staged.items[2]!.count = 7;
    expect(committed.items[2]!.count).toBe(1);
    expect(staged.items[2]!.count).toBe(7);
  });
});
