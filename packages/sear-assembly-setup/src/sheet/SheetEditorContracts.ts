import type { SheetKernelConfiguration } from '@searsuite/sear-assembly-sheet-kernel';
import type { TextPresentationAdapters } from '../PresentationInfrastructure';
import type { PresentationPluginOptions } from '@searsuite/sear-assembly-plugin';
import { type SheetEditor } from '@searsuite/sear-assembly-commands';
import { type SheetDocumentState, type SheetSessionState } from '@searsuite/sear-assembly-sheet-state';
import { type FileDownload } from '@searsuite/sear-foundation-platform';
import { type SheetViewImplementation } from './SheetViewContracts';

import {
  type Platform,
  type PlatformBinding,
  WebServiceClient,
  XmlDocumentParser,
  XmlXPathEngine,
  XmlXPathAdapter,
} from '@searsuite/sear-foundation-platform';
import { type UserInteractionService } from '@searsuite/sear-foundation-user-interaction';

import { type CollabTransport } from '@searsuite/sear-plugin-collab';

import { type SheetPlugin, type SheetPluginImplementation } from '@searsuite/sear-assembly-commands';
import { type SearFormulaBar, type SearToolbar } from '@searsuite/sear-assembly-plugin';
import { type SheetClipboard } from '@searsuite/sear-plugin-clipboard';
import { type RenderContext } from '@searsuite/sear-render-context';
import { type EventRegistrar } from '@searsuite/sear-render-event-engine';
import { type TextShaper } from '@searsuite/sear-render-metrics';
import { type Scroller } from '@searsuite/sear-render-scroll';
import { type SheetEmbeddedEditor } from '@searsuite/sear-sheet-editor-contract';

import { type IFunctionRegistry } from '@searsuite/sear-domain-formula-engine';

/** Constructor contract for DI-registered adapter implementations. */
export type InjectableImplementation<T> = new (...args: never[]) => T;

/** Platform-specific services required to assemble the default sheet editor. */
export interface SheetEditorAdapters extends TextPresentationAdapters, PlatformBinding {
  /** Create the visible, off-screen and hit-testing render contexts for this mount. */
  createRenderContexts(platform: Platform): {
    renderContext: RenderContext;
    offScreenRenderContext: RenderContext;
    hitRenderContext: RenderContext;
  };
  /** Creates an editor-local text shaper; omission uses render-context measurements. */
  createTextShaper?(renderContext: RenderContext): TextShaper;
  /** Host scrolling adapter connected to the Sheet viewport. */
  scroller: InjectableImplementation<Scroller>;
  /** Platform adapter for registering render surface events. */
  eventRegistrar: InjectableImplementation<EventRegistrar>;
  /** Optional transport for synchronizing committed Sheet changes. */
  collabTransport?: InjectableImplementation<CollabTransport>;
  /** Optional host toolbar; omit it when the host has no toolbar surface. */
  toolbar?: InjectableImplementation<SearToolbar>;
  /** Optional formula input surface supplied by the host. */
  formulaBar?: InjectableImplementation<SearFormulaBar>;
  /** Optional host file-save capability; existing environment bindings take precedence. The editor owns newly created adapters. */
  fileDownload?: InjectableImplementation<FileDownload>;
  /** Host-owned service for decisions that require a user response. */
  userInteraction?: InjectableImplementation<UserInteractionService>;
  /** Host XML parser paired with the XPath engine; unavailable when omitted. */
  xmlDocumentParser?: InjectableImplementation<XmlDocumentParser>;
  /** Host XPath engine paired with the XML parser; unavailable when omitted. */
  xmlXPathEngine?: InjectableImplementation<XmlXPathEngine>;
  /** Optional complete XML/XPath override used by XML-backed formula plugins. */
  xmlXPathEvaluator?: InjectableImplementation<XmlXPathAdapter>;
  /** Asynchronous web-service transport used by host-managed formula caches. */
  webServiceClient?: InjectableImplementation<WebServiceClient>;
  /** Creates the function catalog owned by this editor or its parent workbook. */
  createFunctionRegistry?(): IFunctionRegistry;
  /** Optional host clipboard service used by Sheet editing features. */
  clipboard?: InjectableImplementation<SheetClipboard>;
}

/**
 * Inputs used to assemble one Sheet editor instance.
 *
 * `sheetState` supplies the initial document; `adapters` supplies the host
 * services and render contexts. Optional plugins extend the default feature
 * set, while `sessionState` restores editor-local values after a remount.
 */
export interface SheetEditorConfiguration extends PresentationPluginOptions, Pick<SheetKernelConfiguration, 'registerSheetServices'> {
  /** Mounts drawing views without native editing and selection interactions. */
  renderOnly?: boolean;
  /** Raster density of the initial presentation target. */
  devicePixelRatio?: number;
  /** Initial logical viewport size when supplied by the host. */
  viewport?: { width: number; height: number };
  /** Platform bindings and rendering factories for this Sheet presentation. */
  adapters: SheetEditorAdapters;
  /** Initial document state for the mounted sheet. */
  sheetState: SheetDocumentState;
  /** Default font size used by ordinary Sheet cells. */
  cellFontSize?: number;
  /** Default font family and fallback list used by ordinary Sheet cells. */
  cellFontFamily?: string;
  /** Optional editor used to render and edit rich text embedded in Sheet cells. */
  embeddedEditor?: SheetEmbeddedEditor;
  /** Optional editor-local state restored when remounting a workbook sheet. */
  sessionState?: SheetSessionState;
  /** Receive the public editor when creation finishes. */
  onCreated?(editor: SheetEditor): void;
  /** Additional business plugin implementations installed for this sheet. */
  plugins?: readonly SheetPluginImplementation<SheetPlugin<unknown>>[];
  /** Input, drawing and host UI extensions. */
  viewExtensions?: readonly SheetViewImplementation[];
}
