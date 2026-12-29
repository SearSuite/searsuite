/**
 * Headless Sheet composition for tests, servers, and runtimes without a visual host.
 *
 * @packageDocumentation
 */

export {
  createHeadlessEditor,
  createHeadlessWorkbookEditor,
  type HeadlessCalculationOptions,
  type HeadlessEditor,
  type HeadlessEditorOptions,
  type HeadlessHostOptions,
  type HeadlessWorkbookEditor,
  type HeadlessWorkbookEditorOptions,
} from './createHeadlessEditor';
export { NodeXmlDocumentParser } from './node/NodeXmlDocumentParser';
export { NodeXmlXPathEngine } from './node/NodeXmlXPathEngine';
export { NodeXmlXPathEvaluator } from './node/NodeXmlXPathEvaluator';

export {
  createHeadlessDocEditor,
  type HeadlessDocEditor,
  type HeadlessDocEditorOptions,
} from './createHeadlessDocEditor';

export {
  createHeadlessBaseBookEditor,
  type HeadlessBaseBookEditor,
  type HeadlessBaseBookEditorOptions,
} from './createHeadlessBaseBookEditor';
export { createHeadlessBoardEditor, type HeadlessBoardEditor, type HeadlessBoardEditorOptions } from './createHeadlessBoardEditor';
export type {EditorCollaborationChannel} from '@searsuite/sear-assembly-base-kernel';
