import { createKeyGenerator } from './createKeyGenerator';
import { type OwnerKey } from './OwnerKey';

const createKey = createKeyGenerator();

/**
 * SearKey class for generating unique identifiers within the Sear framework.
 *
 * This class is primarily used for plugin identification and namespace management
 * in the Sear document editing system. Each instance receives a uniquely generated
 * key that prevents naming collisions even when multiple plugins with the same
 * base name are loaded.
 *
 * Use cases:
 * - Plugin identification: Each plugin instance gets a unique key for internal references
 * - State management: Creating unique state keys for different plugin instances
 * - Event system: Identifying event listeners and handlers from different sources
 * - Namespace isolation: Preventing key collisions in shared state objects
 *
 * @example
 * ```typescript
 * const key1 = new SearKey('plugin'); // Returns key='plugin$'
 * const key2 = new SearKey('plugin'); // Returns key='plugin$1'
 * const key3 = new SearKey('plugin'); // Returns key='plugin$2'
 * const key4 = new SearKey('state');  // Returns key='state$'
 * ```
 */
export class SearKey implements OwnerKey {
  /**
   * The unique key string generated for this instance.
   * Format: '{baseName}$' for the first instance, '{baseName}${count}' for subsequent ones.
   */
  public key: string;

  /**
   * Creates a new SearKey instance with a unique identifier.
   *
   * @param key - The base name for this key (default: 'plugin').
   *              Should be descriptive and represent the purpose of this key.
   */
  constructor(key: string = 'plugin') {
    this.key = createKey(key);
  }
}
