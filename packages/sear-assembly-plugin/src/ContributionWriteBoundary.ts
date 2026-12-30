import { SearError } from '@searsuite/sear-foundation-error';

const writeChecks = new WeakMap<object, () => void>();

/** Seals setup-time contribution registries after editor startup. */
export function sealContributionWrites(owner: object, assertWrite: () => void): void {
  if (writeChecks.has(owner)) throw new SearError('Contribution write boundary is already installed.');
  writeChecks.set(owner, assertWrite);
  Object.freeze(owner);
}

/** Checks registration changes without adding work to query or planning paths. */
export function assertContributionWrite(owner: object): void {
  writeChecks.get(owner)?.();
}
