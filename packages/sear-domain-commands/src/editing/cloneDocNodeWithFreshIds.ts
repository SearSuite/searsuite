import { type Schema } from '@searsuite/sear-domain-doc';

/** Copies a portable node tree with new editor-local identities for insertion. */
export function cloneDocNodeWithFreshIds(schema: Schema, createNodeId?: () => string): Schema {
  return {
    ...schema,
    id: createNodeId?.(),
    ...(schema.content ? { content: schema.content.map((child) => cloneDocNodeWithFreshIds(child, createNodeId)) } : {}),
  };
}
