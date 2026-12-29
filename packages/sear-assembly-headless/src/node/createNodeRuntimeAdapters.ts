import type { SheetRuntimeAdapters } from '@searsuite/sear-assembly-sheet-kernel';
import { IFormulaDateSystemProvider, IFormulaIterationSettingsProvider } from '@searsuite/sear-domain-formula-engine';
import { NodePlatform, NodeWebServiceClient } from '@searsuite/sear-node-adapters';
import type { HeadlessHostOptions } from '../createHeadlessEditor';
import { createHeadlessFunctionRegistry } from '../headless/HeadlessFunctionRegistry';
import { NodeXmlDocumentParser } from './NodeXmlDocumentParser';
import { NodeXmlXPathEngine } from './NodeXmlXPathEngine';

/** Bind calculation providers and the optional clock to a single Node runtime. */
export function createNodeRuntimeAdapters(options: HeadlessHostOptions): SheetRuntimeAdapters {
  class NodeClockPlatform extends NodePlatform {
    public override currentDateTime(): number {
      return options.currentDateTime?.() ?? super.currentDateTime();
    }
  }
  return {
    platform: options.currentDateTime ? NodeClockPlatform : NodePlatform,
    ...(options.collabTransport ? { collabTransport: options.collabTransport } : {}),
    createFunctionRegistry: createHeadlessFunctionRegistry,
    xmlDocumentParser: NodeXmlDocumentParser,
    xmlXPathEngine: NodeXmlXPathEngine,
    webServiceClient: NodeWebServiceClient,
    registerEnvironment(container) {
      if (options.dateSystem !== undefined)
        container.registerInstance(IFormulaDateSystemProvider.symbol, { getDateSystem: () => options.dateSystem });
      if (options.iteration !== undefined)
        container.registerInstance(IFormulaIterationSettingsProvider.symbol, { getSettings: () => options.iteration });
    },
  };
}
