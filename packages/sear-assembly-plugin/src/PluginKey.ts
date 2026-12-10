import { createKeyGenerator, type OwnerKey } from '@searsuite/sear-foundation-common';

const createKey = createKeyGenerator();

/**
 * Stable unique key assigned to one plugin instance.
 *
 * Plugin managers use this key to store state, render nodes, and diagnostics
 * without requiring plugin classes to be singleton values.
 */
export class PluginKey implements OwnerKey {
  /** Unique plugin key string. */
  public readonly key: string;

  /**
   * Constructs a key using the provided base name.
   * @param key - Human-readable plugin key prefix.
   */
  constructor(key: string = 'plugin') {
    this.key = createKey(key);
    Object.freeze(this);
  }
}
