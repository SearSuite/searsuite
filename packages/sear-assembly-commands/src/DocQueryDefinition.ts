import { defineImmutableQuery, defineQuery, defineReaderQuery, type QueryDefinition } from './QueryDefinition';

/** Stable typed query contract owned by a document feature. */
export interface DocQueryDefinition<Input, Result> extends QueryDefinition<Input, Result> {}

/** Creates a document query returning a detached result. */
export function defineDocQuery<Input = void, Result = unknown>(id: string): DocQueryDefinition<Input, Result> {
  return defineQuery<Input, Result>(id);
}
export type DocQueryInput<Definition> = Definition extends DocQueryDefinition<infer Input, unknown> ? Input : never;
export type DocQueryResult<Definition> = Definition extends DocQueryDefinition<unknown, infer Result> ? Result : never;

/** Defines a document query whose projection is exposed through a protected reader. */
export function defineDocReaderQuery<Input = void, Result = unknown>(id: string): DocQueryDefinition<Input, Result> {
  return defineReaderQuery<Input, Result>(id);
}

/** Defines a query over deeply frozen committed data without copying a complete document. */
export function defineDocImmutableQuery<Input = void, Result = unknown>(id: string): DocQueryDefinition<Input, Result> {
  return defineImmutableQuery<Input, Result>(id);
}
