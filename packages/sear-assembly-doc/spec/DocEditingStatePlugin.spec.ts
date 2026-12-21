import { DocEditingStatePlugin } from '@searsuite/sear-assembly-doc';
import { type DocCommand } from '@searsuite/sear-domain-commands';
import { createTransaction, Transaction } from '@searsuite/sear-domain-transaction';

import { isInsideCommandExecution, runInsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import { DocNodeRegistry, DocSelectionRegistry, createDocTextSelectionState, getPrimaryDocTextRange } from '@searsuite/sear-domain-doc';
import { RichDocOT } from '@searsuite/sear-domain-ot';

// Mock dependencies
jest.mock('@searsuite/sear-domain-commands', () => ({
  ...jest.requireActual('@searsuite/sear-domain-commands'),
  DocTransaction: class {},
  inputCommand: jest.fn(() => (tr: any, state: any) => ({ steps: [], getMeta: () => undefined })),
  deleteBackwardCommand: jest.fn(() => (tr: any, state: any) => ({ steps: [], getMeta: () => undefined })),
  splitParagraphCommand: jest.fn(() => (tr: any, state: any) => ({ steps: [], getMeta: () => undefined })),
  selectAllCommand: jest.fn(() => (tr: any, state: any) => ({ steps: [], getMeta: () => undefined })),
  moveCursorCommand: jest.fn(() => (tr: any, state: any) => ({ steps: [], getMeta: () => undefined })),
}));

jest.mock('@searsuite/sear-domain-ot', () => ({
  ...jest.requireActual('@searsuite/sear-domain-ot'),
  RichDocOT: {
    applyCopyOnWrite: jest.fn((root, ops) => ({
      ...root,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'applied' }] }],
    })),
  },
}));

function asDocCommand(command: unknown): DocCommand {
  return command as DocCommand;
}

describe('DocEditingStatePlugin', () => {
  let plugin: DocEditingStatePlugin;

  beforeEach(() => {
    plugin = new DocEditingStatePlugin(new DocNodeRegistry(), new DocSelectionRegistry());
  });

  it('does not let document or selection listeners mutate an assembled session', () => {
    let hasBusAuthority = true;
    const runWithoutAuthority = <Value>(callback: () => Value): Value => {
      hasBusAuthority = false;
      try {
        return callback();
      } finally {
        hasBusAuthority = true;
      }
    };
    plugin.enforceSessionWriteBoundary(() => hasBusAuthority && isInsideCommandExecution(), {}, runWithoutAuthority);
    plugin.sealSessionRestoration();
    const errors: unknown[] = [];
    const attemptWrite = () => {
      try {
        runInsideCommandExecution('forged', () => plugin.clearSession());
      } catch (error) {
        errors.push(error);
      }
    };
    plugin.subscribeDocument(attemptWrite);
    plugin.subscribeSelection(attemptWrite);
    const transaction = createTransaction(DocEditingStatePlugin.pluginKey);
    transaction.addOperation([{ p: [0] } as never]);

    runInsideCommandExecution('doc.test', () => plugin.onTransactionCommitted(transaction));

    expect(errors).toHaveLength(2);
    errors.forEach((error) =>
      expect(error).toMatchObject({
        message: expect.stringContaining('editor.commands.run'),
      }),
    );
  });

  it('isolates failed document and selection listeners', () => {
    const delivered: string[] = [];
    plugin.subscribeDocument(() => {
      throw new Error('document listener failed');
    });
    plugin.subscribeDocument(() => delivered.push('document'));
    plugin.subscribeSelection(() => {
      throw new Error('selection listener failed');
    });
    plugin.subscribeSelection(() => delivered.push('selection'));

    expect(() => plugin.resetSession([])).not.toThrow();
    expect(delivered).toEqual(['document', 'selection']);
  });

  it('should register state correctly', () => {
    const registered = plugin.registerState();
    expect(registered.key).toBe(DocEditingStatePlugin.pluginKey);
    expect(registered.state).toBeDefined();
  });

  it('ignores transactions belonging to another owner', () => {
    const dummyState = plugin.session;
    const dummyTransaction = {} as Transaction;
    expect(plugin.apply(dummyState, dummyTransaction)).toBeNull();
  });

  it('should reset session with and without selection', () => {
    const doc: any[] = [{ type: 'paragraph' }];

    // Without selection
    plugin.resetSession(doc);
    expect(plugin.session.pendingDoc).toBe(doc);
    expect(getPrimaryDocTextRange(plugin.session.docSelection)).toEqual({
      anchor: { path: [0, 0], offset: 0 },
      head: { path: [0, 0], offset: 0 },
    });

    // With selection
    const customSelection = {
      anchor: { path: [0, 0], offset: 1 },
      head: { path: [0, 0], offset: 2 },
    };
    const selection = createDocTextSelectionState(customSelection);
    plugin.resetSession(doc, selection);
    expect(plugin.session.docSelection).toBe(selection);
  });

  it('should clear session', () => {
    plugin.resetSession([{ type: 'paragraph' }] as any);
    plugin.clearSession();
    expect(plugin.session.pendingDoc).toEqual([]);
    expect(getPrimaryDocTextRange(plugin.session.docSelection)).toEqual({
      anchor: { path: [0, 0], offset: 0 },
      head: { path: [0, 0], offset: 0 },
    });
    expect(plugin.session.preferredX).toBeNull();
    expect(plugin.getLastSnapshot()).toBeNull();
  });

  it('should set last snapshot', () => {
    const snapshot: any = { lines: [] };
    plugin.setLastSnapshot(snapshot);
    expect(plugin.getLastSnapshot()).toBe(snapshot);
  });

  it('creates and applies a transaction with ops and selection mapping', () => {
    const mockStep = {
      ops: [{ type: 'mockOp', p: [] }],
      mapTextRange: jest.fn((sel) => sel),
    };
    const mockCommand = jest.fn(() => ({
      steps: [mockStep],
      getMeta: jest.fn().mockReturnValue(undefined),
    }));

    const transaction = plugin.createTransaction(asDocCommand(mockCommand));
    const nextState = plugin.apply(plugin.getState(), transaction);
    expect(nextState).not.toBeNull();
    plugin.setState(nextState!);

    expect(plugin.session.pendingDoc.length).toBeGreaterThan(0);
    expect(mockStep.mapTextRange).toHaveBeenCalled();
    expect(transaction.operations).toEqual([{ type: 'mockOp', p: [] }]);
  });

  it('creates transactions with preferredX metadata', () => {
    const mockCommand = jest.fn(() => ({
      steps: [],
      getMeta: jest.fn((key) => {
        if (key === 'preferredX') return 100;
        return undefined;
      }),
    }));

    const transaction = plugin.createTransaction(asDocCommand(mockCommand));
    const nextState = plugin.apply(plugin.getState(), transaction);
    plugin.setState(nextState!);
    expect(plugin.session.preferredX).toBe(100);
  });

  it('should handle preferredX explicitly set to null', () => {
    const mockCommand = jest.fn(() => ({
      steps: [],
      getMeta: jest.fn((key) => {
        if (key === 'preferredX') return null;
        return undefined;
      }),
    }));

    const transaction = plugin.createTransaction(asDocCommand(mockCommand));
    const nextState = plugin.apply(plugin.getState(), transaction);
    plugin.setState(nextState!);
    expect(plugin.session.preferredX).toBeNull();
  });

  it('handles selectionOnly meta through public input handlers', () => {
    const mockCommand = jest.fn(() => ({
      steps: [],
      getMeta: jest.fn((key) => {
        if (key === 'selectionOnly') return true;
        return undefined;
      }),
    }));

    const transaction = plugin.createTransaction(asDocCommand(mockCommand));
    expect(transaction.getMeta('docInput.selectionOnly')).toBe(true);
  });

  it.each([
    ['insert', (owner: DocEditingStatePlugin) => owner.createInputTransaction('a')],
    ['split', (owner: DocEditingStatePlugin) => owner.createSplitParagraphTransaction()],
    ['delete', (owner: DocEditingStatePlugin) => owner.createDeleteTransaction()],
    ['selectAll', (owner: DocEditingStatePlugin) => owner.createSelectAllTransaction()],
    ['navigate', (owner: DocEditingStatePlugin) => owner.createArrowTransaction('right', false)],
  ] as const)('plans %s without bypassing state ownership', (_name, build) => {
    const before = plugin.session;
    const transaction = build(plugin);
    expect(transaction.pluginKey).toBe(DocEditingStatePlugin.pluginKey);
    expect(plugin.session).toBe(before);
  });

  it('should handle non-array content returned from OT', () => {
    const mockStep = {
      ops: [{ type: 'mockOp', p: [] }],
      mapTextRange: jest.fn((sel) => sel),
    };
    const mockCommand = jest.fn(() => ({
      steps: [mockStep],
      getMeta: jest.fn().mockReturnValue(undefined),
    }));

    (RichDocOT.applyCopyOnWrite as jest.Mock).mockReturnValueOnce({ content: null });
    const transaction = plugin.createTransaction(asDocCommand(mockCommand));
    const nextState = plugin.apply(plugin.getState(), transaction);
    plugin.setState(nextState!);
    expect(plugin.session.pendingDoc).toEqual([]);
  });
});
