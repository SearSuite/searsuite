import { createHeadlessFunctionRegistry } from './headless/HeadlessFunctionRegistry';
import { IFunctionRegistry } from '@searsuite/sear-domain-formula-engine';
import { createBaseBook, type BaseBook, type BaseKernelConfiguration } from '@searsuite/sear-assembly-base-kernel';
import { NodePlatform } from '@searsuite/sear-node-adapters';

/** A BaseBook with Node services and no mounted presentation. */
export type HeadlessBaseBookEditor = BaseBook;
/** Document, session and plugin options for a Node-hosted book. */
export type HeadlessBaseBookEditorOptions = Omit<BaseKernelConfiguration, 'adapters'>;

/** Shares Base business composition without allocating render or input services. */
export function createHeadlessBaseBookEditor(options: HeadlessBaseBookEditorOptions): HeadlessBaseBookEditor {
  const { onCreated } = options;
  return createBaseBook({
    documentState: options.documentState,
    ...(options.sessionState && { sessionState: options.sessionState }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.collaboration && { collaboration: options.collaboration }),
    ...(onCreated && { onCreated: onCreated.bind(options) }),
    adapters: {
      platform: NodePlatform,
      registerEnvironment(container) {
        container.registerInstance(IFunctionRegistry.symbol, createHeadlessFunctionRegistry());
      },
    },
  });
}
