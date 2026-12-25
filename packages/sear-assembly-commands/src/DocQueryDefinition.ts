// Keep the exact generic definition. Inferring through a derived interface
// strips explicit undefined from optional type markers in some TS hosts.
export {
  defineQuery as defineDocQuery,
  defineReaderQuery as defineDocReaderQuery,
  defineImmutableQuery as defineDocImmutableQuery,
  type QueryDefinition as DocQueryDefinition,
  type QueryInput as DocQueryInput,
  type QueryResult as DocQueryResult,
} from './QueryDefinition';
