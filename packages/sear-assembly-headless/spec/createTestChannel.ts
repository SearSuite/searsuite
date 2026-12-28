import type { EditorCollaborationChannel as Channel } from '../src';
type Apply = Parameters<Channel['attachRemoteApplier']>[0];

/** Test transport for operations already transformed by the shared algebra. */
export function createTestChannel(ownerId: string) {
  let apply: Apply | undefined;
  let serverRevision = 0;
  return {
    registerContributor: jest.fn(),
    submitLocal: jest.fn(),
    attachRemoteApplier(listener: Apply) {
      apply = listener;
      return () => {
        apply = undefined;
      };
    },
    receive(operations: Parameters<Apply>[0]['operations'], id = ownerId) {
      if (!apply) throw new Error('detached channel');
      apply({ ownerId: id, operations, serverRevision: ++serverRevision });
    },
  };
}
