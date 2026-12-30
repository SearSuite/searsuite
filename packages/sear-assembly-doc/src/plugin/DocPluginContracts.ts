import { createDocRegistryRegistrar } from '@searsuite/sear-assembly-commands';
import { DocCommandBus, DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';

import {
  BusinessPlugin,
  type PluginImplementation,
  type PluginManager,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import {
  DocNodeRegistry,
  RichTextBlockFlowRegistry,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
  type RichTextBlockFlowContribution,
  type RichTextInlineStyleContribution,
  type RichTextLineBoxContribution,
} from '@searsuite/sear-domain-doc';
import { type Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { defineDocRuntimeCapability, DocRuntimeExtensionRegistry } from './DocRuntimeExtensionRegistry';

/** State and command capabilities available to document feature owners. */
export interface DocPluginSetupRuntime {
  /** Resolves optional services contributed by document features. */
  readonly extensions: DocRuntimeExtensionRegistry;
  /** Host operations available without a mounted presentation. */
  readonly platform: Platform;
  /** Document settings used by business features. */
  readonly config: ConfigEngine;
  /** Query registry for reading document projections and feature state. */
  readonly queries: DocQueryRegistry;
  /** State observations published to hosts and other features. */
  readonly observations: ObservationRegistry;
  /** Local plugin snapshots for restoring a document session. */
  readonly session: SessionStateRegistry;
  /** Tracks registered document owners and their transaction contracts. */
  readonly plugins: PluginManager;
  /** Shared editing state and registries for document structure, styles and flow. */
  readonly document: {
    readonly input: DocEditingStatePlugin;
    readonly nodes: DocNodeRegistry;
    readonly inlineStyles: RichTextInlineStyleRegistry;
    readonly lineBoxes: RichTextLineBoxRegistry;
    readonly blockFlows: RichTextBlockFlowRegistry;
  };
}
/** Business capabilities available after the command dispatcher is bound. */
export interface DocPluginRuntime extends DocPluginSetupRuntime {
  /** Dispatches typed document commands once setup has finished. */
  readonly commands: DocCommandBus;
}
/** Typed keys for discovering document capabilities supplied by other plugins. */
export const DocRuntimeCapability = {
  Config: defineDocRuntimeCapability<ConfigEngine>('doc.runtime.config'),
  Platform: defineDocRuntimeCapability<Platform>('doc.runtime.platform'),
  Commands: defineDocRuntimeCapability<DocCommandBus>('doc.runtime.commands'),
  Queries: defineDocRuntimeCapability<DocQueryRegistry>('doc.runtime.queries'),
  Observations: defineDocRuntimeCapability<ObservationRegistry>('doc.runtime.observations'),
  Session: defineDocRuntimeCapability<SessionStateRegistry>('doc.runtime.session'),
  Plugins: defineDocRuntimeCapability<PluginManager>('doc.runtime.plugins'),
  Document: defineDocRuntimeCapability<DocPluginRuntime['document']>('doc.runtime.document'),
  InlineStyles: defineDocRuntimeCapability<RichTextInlineStyleRegistry>('doc.runtime.inlineStyles'),
  LineBoxes: defineDocRuntimeCapability<RichTextLineBoxRegistry>('doc.runtime.lineBoxes'),
  BlockFlows: defineDocRuntimeCapability<RichTextBlockFlowRegistry>('doc.runtime.blockFlows'),
} as const;

/** Services available while createDocEditor() registers document plugins. */
export interface DocPluginServiceContext {
  /** DI container used by the document assembly root. */
  readonly container: Container;
}

/** Neutral services available while document plugins are configured. */
export interface DocPluginSetupContext {
  /** DI container used by the document assembly root. */
  readonly container: Container;
  /** Runtime services available to document plugins. */
  readonly runtime: DocPluginSetupRuntime;
}

/** Initialized document capabilities with commands and subscriptions. */
export interface DocPluginRuntimeContext extends DocPluginSetupContext {
  readonly runtime: DocPluginRuntime;
}

/** Declares the effect of a feature's document mutations on the content view. */
export interface DocPluginRenderImpact {
  /** Request a visual refresh even if block geometry remains unchanged. */
  readonly repaint: boolean;
  /** Mark affected content for layout before the next paint. */
  readonly reflow: boolean;
}

/** Convenience base class for a Plugin targeting createDocEditor(). */
export abstract class DocPlugin<StateType>
  extends BusinessPlugin<StateType, DocPluginSetupContext, DocPluginRuntimeContext>
  implements DocPluginRenderImpact
{
  /** Whether the feature changes the painted content. */
  public abstract readonly repaint: boolean;
  /** Whether the feature changes document layout or text metrics. */
  public abstract readonly reflow: boolean;

  /** Registers plugin-owned inline text style readers and mutation policies. */
  public registerInlineStyles?(registry: RichTextInlineStyleRegistry): void;

  /** Registers plugin-owned rich-text line box resolvers. */
  public registerLineBoxes?(registry: RichTextLineBoxRegistry): void;

  /** Registers plugin-owned top-level block flow resolvers. */
  public registerBlockFlows?(registry: RichTextBlockFlowRegistry): void;

}

/** Injectable DocPlugin class accepted by createDocEditor(). */
export type DocPluginImplementation<TPlugin extends DocPlugin<unknown>> = PluginImplementation<TPlugin>;

/** Registers every inline text-style contribution owned by document plugins. */
export function registerDocPluginInlineStyles(
  plugins: readonly unknown[],
  registry: RichTextInlineStyleRegistry,
): () => void {
  const unregisterContributions: Array<() => void> = [];
  const registrar = createDocInlineStyleRegistrationRecorder(registry, unregisterContributions);
  try {
    plugins.forEach(function registerDocPluginInlineStyle(plugin) {
      if (hasDocInlineStyleRegistrar(plugin)) plugin.registerInlineStyles(registrar);
    });
  } catch (error) {
    unregisterRecordedDocInlineStyles(unregisterContributions);
    throw error;
  }
  return function unregisterDocPluginInlineStyles(): void {
    unregisterRecordedDocInlineStyles(unregisterContributions);
  };
}

/** Registers every rich-text line box contribution owned by document plugins. */
export function registerDocPluginLineBoxes(plugins: readonly unknown[], registry: RichTextLineBoxRegistry): () => void {
  const unregisterContributions: Array<() => void> = [];
  const registrar = createDocLineBoxRegistrationRecorder(registry, unregisterContributions);
  try {
    plugins.forEach(function registerDocPluginLineBox(plugin) {
      if (hasDocLineBoxRegistrar(plugin)) plugin.registerLineBoxes(registrar);
    });
  } catch (error) {
    unregisterRecordedDocLineBoxes(unregisterContributions);
    throw error;
  }
  return function unregisterDocPluginLineBoxes(): void {
    unregisterRecordedDocLineBoxes(unregisterContributions);
  };
}

/** Registers every top-level block flow contribution owned by document plugins. */
export function registerDocPluginBlockFlows(
  plugins: readonly unknown[],
  registry: RichTextBlockFlowRegistry,
): () => void {
  const unregisterContributions: Array<() => void> = [];
  const registrar = createDocBlockFlowRegistrationRecorder(registry, unregisterContributions);
  try {
    plugins.forEach(function registerDocPluginBlockFlow(plugin) {
      if (hasDocBlockFlowRegistrar(plugin)) plugin.registerBlockFlows(registrar);
    });
  } catch (error) {
    unregisterRecordedDocBlockFlows(unregisterContributions);
    throw error;
  }
  return function unregisterDocPluginBlockFlows(): void {
    unregisterRecordedDocBlockFlows(unregisterContributions);
  };
}

interface DocInlineStyleRegistrar {
  registerInlineStyles(registry: RichTextInlineStyleRegistry): void;
}

function hasDocInlineStyleRegistrar(plugin: unknown): plugin is DocInlineStyleRegistrar {
  return typeof (plugin as { registerInlineStyles?: unknown }).registerInlineStyles === 'function';
}

interface DocLineBoxRegistrar {
  registerLineBoxes(registry: RichTextLineBoxRegistry): void;
}

interface DocBlockFlowRegistrar {
  registerBlockFlows(registry: RichTextBlockFlowRegistry): void;
}

function hasDocLineBoxRegistrar(plugin: unknown): plugin is DocLineBoxRegistrar {
  return typeof (plugin as { registerLineBoxes?: unknown }).registerLineBoxes === 'function';
}

function hasDocBlockFlowRegistrar(plugin: unknown): plugin is DocBlockFlowRegistrar {
  return typeof (plugin as { registerBlockFlows?: unknown }).registerBlockFlows === 'function';
}

function createDocInlineStyleRegistrationRecorder(
  registry: RichTextInlineStyleRegistry,
  unregisterContributions: Array<() => void>,
): RichTextInlineStyleRegistry {
  return createDocRegistryRegistrar(registry, (contribution: RichTextInlineStyleContribution) => {
    const unregister = registry.register(contribution);
    unregisterContributions.push(unregister);
    return unregister;
  });
}

function createDocLineBoxRegistrationRecorder(
  registry: RichTextLineBoxRegistry,
  unregisterContributions: Array<() => void>,
): RichTextLineBoxRegistry {
  return createDocRegistryRegistrar(registry, (contribution: RichTextLineBoxContribution) => {
    const unregister = registry.register(contribution);
    unregisterContributions.push(unregister);
    return unregister;
  });
}

function createDocBlockFlowRegistrationRecorder(
  registry: RichTextBlockFlowRegistry,
  unregisterContributions: Array<() => void>,
): RichTextBlockFlowRegistry {
  return createDocRegistryRegistrar(registry, (contribution: RichTextBlockFlowContribution) => {
    const unregister = registry.register(contribution);
    unregisterContributions.push(unregister);
    return unregister;
  });
}

function unregisterRecordedDocBlockFlows(unregisters: readonly (() => void)[]): void {
  for (let index = unregisters.length - 1; index >= 0; index--) unregisters[index]();
}

function unregisterRecordedDocInlineStyles(unregisterContributions: Array<() => void>): void {
  for (let index = unregisterContributions.length - 1; index >= 0; index--) unregisterContributions[index]();
  unregisterContributions.length = 0;
}

function unregisterRecordedDocLineBoxes(unregisterContributions: Array<() => void>): void {
  for (let index = unregisterContributions.length - 1; index >= 0; index--) unregisterContributions[index]();
  unregisterContributions.length = 0;
}
