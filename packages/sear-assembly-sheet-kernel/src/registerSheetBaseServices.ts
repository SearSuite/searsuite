import {
  ConfigEngine,
  defaultSheetConfig,
  type EditorDefaultConfigOverrides,
  type SheetConfig,
} from '@searsuite/sear-assembly-config';
import {
  SessionStateRegistry,
  SheetClipboardTransferRegistry,
  SheetFormatTransferRegistry,
} from '@searsuite/sear-assembly-plugin';
import {
  PipelineStepExecutorRegistry,
  PluginManager,
  SheetInteractionReducerRegistry,
  SheetInteractionStore,
} from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import {
  UnavailableWebServiceClient,
  UnavailableXmlDocumentParser,
  UnavailableXmlXPathEngine,
  Platform,
  registerPlatform,
  WebServiceClient,
  XmlDocumentParser,
  XmlXPathEngine,
  XmlXPathAdapter,
  XmlXPathEvaluator,
} from '@searsuite/sear-foundation-platform';

import { SubscriptionManager } from '@searsuite/sear-foundation-subscription';
import { SheetDisplayedValueChanges } from '@searsuite/sear-domain-cell-types';
import { DataEngine } from '@searsuite/sear-domain-state';
import { SheetDataEngine } from '@searsuite/sear-domain-sheet';
import { type SheetRuntimeAdapters } from './SheetKernelContracts';
import { SheetKernel } from './SheetKernel';
import { SheetFormulaPriority } from './SheetFormulaPriority';
/** Registers platform and business state services without allocating presentation resources. */
export function registerSheetBaseServices(
  container: Container,
  adapters: Partial<Pick<
    SheetRuntimeAdapters,
    'platform' | 'platformInstance' | 'xmlDocumentParser' | 'xmlXPathEngine' | 'xmlXPathEvaluator' | 'webServiceClient'
  >>,
  defaultConfigOverrides: EditorDefaultConfigOverrides<SheetConfig> = {},
) {
  const base = registerSheetStateServices(container, adapters, defaultConfigOverrides);
  registerSheetFormulaAdapters(container, adapters);
  return base;
}

/** Editor assembly installs its host bindings between the state and formula phases. */
export function registerSheetStateServices(
  container: Container,
  adapters: Partial<Pick<SheetRuntimeAdapters, 'platform' | 'platformInstance'>>,
  defaultConfigOverrides: EditorDefaultConfigOverrides<SheetConfig> = {},
) {
  registerPlatform(container, adapters);
  container.registerFactory(
    SheetDisplayedValueChanges.symbol,
    () =>
      new SheetDisplayedValueChanges((error) =>
        container.resolve<Platform>(Platform.symbol).warn('Sheet displayed-value change listener failed.', error),
      ),
    Scope.Singleton,
  );
  container.register(SubscriptionManager.symbol, SubscriptionManager, Scope.Prototype);
  container.register(SessionStateRegistry.symbol, SessionStateRegistry, Scope.Singleton);
  container.registerInstance(SheetFormatTransferRegistry.symbol, new SheetFormatTransferRegistry());
  container.registerInstance(SheetClipboardTransferRegistry.symbol, new SheetClipboardTransferRegistry());
  container.register(SheetInteractionStore.symbol, SheetInteractionStore, Scope.Singleton);
  container.register(SheetInteractionReducerRegistry.symbol, SheetInteractionReducerRegistry, Scope.Singleton);
  container.register(PipelineStepExecutorRegistry.symbol, PipelineStepExecutorRegistry, Scope.Singleton);
  const dataEngine = new SheetDataEngine();
  container.registerInstance(DataEngine.symbol, dataEngine);
  const configEngine = new ConfigEngine(defaultSheetConfig, defaultConfigOverrides);
  container.registerInstance(ConfigEngine.symbol, configEngine);
  container.register(SheetFormulaPriority.symbol, SheetFormulaPriority, Scope.Singleton);
  const publicationToken = {};
  container.registerFactory(SheetKernel.symbol, () => new SheetKernel(
    container.resolve(PluginManager.symbol),
    dataEngine,
    configEngine,
    container.resolve(SheetInteractionStore.symbol),
    container.resolve(PipelineStepExecutorRegistry.symbol),
    container.resolve(Platform.symbol),
    publicationToken,
  ), Scope.Singleton);
  return {
    configEngine,
    dataEngine,
    registerPublicationConsumer: (listener: Parameters<SheetKernel['registerPublicationConsumer']>[0]) =>
      container.resolve<SheetKernel>(SheetKernel.symbol).registerPublicationConsumer(listener, publicationToken),
  };
}

/** Select defaults only after the host and parent workbook have supplied their bindings. */
export function registerSheetFormulaAdapters(
  container: Container,
  adapters: Pick<SheetRuntimeAdapters, 'xmlDocumentParser' | 'xmlXPathEngine' | 'xmlXPathEvaluator' | 'webServiceClient'>,
): void {
  if (!container.hasBinding(XmlDocumentParser.symbol))
    container.registerLazyClass(XmlDocumentParser.symbol, () => adapters.xmlDocumentParser ?? UnavailableXmlDocumentParser);
  if (!container.hasBinding(XmlXPathEngine.symbol))
    container.registerLazyClass(XmlXPathEngine.symbol, () => adapters.xmlXPathEngine ?? UnavailableXmlXPathEngine);
  if (!container.hasBinding(XmlXPathAdapter.symbol)) {
    const evaluator = adapters.xmlXPathEvaluator;
    if (evaluator) container.register(XmlXPathAdapter.symbol, evaluator, Scope.Singleton);
    else container.registerFactory(
      XmlXPathAdapter.symbol,
      () => new XmlXPathEvaluator(
        container.resolve<XmlDocumentParser>(XmlDocumentParser.symbol),
        container.resolve<XmlXPathEngine>(XmlXPathEngine.symbol),
      ),
      Scope.Singleton,
    );
  }
  if (!container.hasBinding(WebServiceClient.symbol))
    container.register(WebServiceClient.symbol, adapters.webServiceClient ?? UnavailableWebServiceClient, Scope.Singleton);
}
