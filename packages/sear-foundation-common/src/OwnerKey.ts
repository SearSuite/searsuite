/** Key object identifying an owner of editor state or transactions. */
export interface OwnerKey {
  /** String label for the owner. Registries may use the key object's identity. */
  readonly key: string;
}
