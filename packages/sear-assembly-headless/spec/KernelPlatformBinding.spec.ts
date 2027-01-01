/** @jest-environment node */
import { createBaseBook } from '@searsuite/sear-assembly-base-kernel';
import { createBoardKernelEditor } from '@searsuite/sear-assembly-board-kernel';
import { createDocKernelEditor } from '@searsuite/sear-assembly-doc-kernel';
import { createSheetKernelEditor } from '@searsuite/sear-assembly-sheet-kernel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { Inject, Injectable, type Container } from '@searsuite/sear-foundation-di';
import { Platform, type PlatformBinding } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';

type Host = PlatformBinding & { registerEnvironment(container: Container): void };
const assemble = {
  Sheet: (adapters: Host) => createSheetKernelEditor({ adapters, sheetState: createEmptySheetDocumentState(2, 2) }),
  Doc: (adapters: Host) => createDocKernelEditor({ adapters, documentState: { document: [] } }),
  Base: (adapters: Host) => createBaseBook({ adapters, documentState: createBaseSnapshot() }),
  Board: (adapters: Host) => createBoardKernelEditor({ adapters, documentState: { nodes: [] } }),
};

describe.each(Object.entries(assemble))('%s platform selection', (_, create) => {
  it('allows an environment to bind a replacement without loading the default', () => {
    const selected = Object.assign(new NodePlatform(), { dispose: jest.fn() });
    const load = jest.fn(() => { throw new Error('disabled'); });
    let owner!: Container;
    const editor = create({
      get platform() { return load(); },
      registerEnvironment(container) {
        owner = container;
        container.registerBorrowedInstance(Platform.symbol, selected);
      },
    });
    try {
      expect(owner.resolve(Platform.symbol)).toBe(selected);
      expect(load).not.toHaveBeenCalled();
    } finally { editor.destroy(); }
    expect(selected.dispose).not.toHaveBeenCalled();
  });

  it('injects host dependencies before creating an owned platform and disposes it once', () => {
    const key = Symbol('host');
    const configured = {};
    const createPlatform = jest.fn();
    const dispose = jest.fn();
    @Injectable()
    class Selected extends NodePlatform {
      constructor(@Inject(key) argument: object) {
        super();
        createPlatform(argument);
      }
      dispose() { dispose(); }
    }
    const editor = create({
      platform: Selected,
      registerEnvironment(container) { container.registerBorrowedInstance(key, configured); },
    });
    try {
      expect(createPlatform).toHaveBeenCalledTimes(1);
      expect(createPlatform.mock.calls[0]![0]).toBe(configured);
    } finally { editor.destroy(); }
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
