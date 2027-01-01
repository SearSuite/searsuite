import { type SheetEditor, type SheetPlugin, type SheetPluginImplementation } from '@searsuite/sear-assembly-commands';
import { type SheetDocumentState, type SheetSessionState } from '@searsuite/sear-assembly-sheet-state';
import { type IFunctionRegistry } from '@searsuite/sear-domain-formula-engine';
import { type Container } from '@searsuite/sear-foundation-di';
import {
  type FileDownload,
  type PlatformBinding,
  type WebServiceClient,
  type XmlDocumentParser,
  type XmlXPathEngine,
  type XmlXPathAdapter,
} from '@searsuite/sear-foundation-platform';
import { type UserInteractionService } from '@searsuite/sear-foundation-user-interaction';
import { type SheetClipboard } from '@searsuite/sear-plugin-clipboard';
import { type CollabTransport } from '@searsuite/sear-plugin-collab';

/** Constructor registered in an editor-local service container. */
export type RuntimeServiceImplementation<Service> = new (...args: never[]) => Service;

/** Host services required by the Sheet business runtime. */
export interface SheetRuntimeAdapters extends PlatformBinding {
  readonly collabTransport?: RuntimeServiceImplementation<CollabTransport>;
  readonly clipboard?: RuntimeServiceImplementation<SheetClipboard>;
  readonly fileDownload?: RuntimeServiceImplementation<FileDownload>;
  readonly userInteraction?: RuntimeServiceImplementation<UserInteractionService>;
  readonly xmlDocumentParser?: RuntimeServiceImplementation<XmlDocumentParser>;
  readonly xmlXPathEngine?: RuntimeServiceImplementation<XmlXPathEngine>;
  readonly xmlXPathEvaluator?: RuntimeServiceImplementation<XmlXPathAdapter>;
  readonly webServiceClient?: RuntimeServiceImplementation<WebServiceClient>;
  createFunctionRegistry?(): IFunctionRegistry;
  registerEnvironment?(container: Container): void;
}

/** Inputs for a business-only Sheet editor. */
export interface SheetKernelConfiguration {
  readonly adapters: SheetRuntimeAdapters;
  /** Workbook-owned services, bound after the original host has installed its environment. */
  registerSheetServices?(container: Container): void;
  readonly sheetState: SheetDocumentState;
  readonly sessionState?: SheetSessionState;
  readonly devicePixelRatio?: number;
  readonly cellFontSize?: number;
  readonly cellFontFamily?: string;
  readonly plugins?: readonly SheetPluginImplementation<SheetPlugin<unknown>>[];
  onCreated?(editor: SheetEditor): void;
}
