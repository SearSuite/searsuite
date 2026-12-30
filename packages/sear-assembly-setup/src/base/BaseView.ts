import type { PluginImplementation } from '@searsuite/sear-assembly-plugin';
import type { QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { Container } from '@searsuite/sear-foundation-di';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import type { RenderViewportSize } from '@searsuite/sear-render-context';
import type { ViewportLayer } from '@searsuite/sear-render-engine';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import type { NodeProperties } from '@searsuite/sear-render-node';
import type { BaseBookConnection } from './BaseBookConnection';
import type { BaseBookViewCommandBus } from './BaseBookViewCommandBus';
import type { BaseBookViewport } from './BaseBookViewCommands';

/** Mount-local registrations and a borrowed three-channel business connection. */
export interface BaseViewSetupContext {
  /** Dependency container local to this BaseBook presentation. */
  readonly container: Container;
  /** Public book connection, presentation registries and initial layout settings. */
  readonly runtime: {
    readonly book: BaseBookConnection;
    readonly commands: BaseBookViewCommandBus;
    readonly queries: QueryRegistry;
    readonly observations: ObservationRegistry;
    readonly initialViewport: RenderViewportSize;
    readonly navigationWidth: number;
    readonly renderOnly: boolean;
  };
}

/** A BaseBook presentation contributes clipped nodes and never receives the backing kernel. */
export abstract class BaseView extends ViewExtensionBase<BaseBookViewport, NodeProperties> {
  /** Prepare editor-local services before the view starts. */
  public configure?(context: BaseViewSetupContext): void;
  /** Register this view's commands on the BaseBook presentation bus. */
  public registerCommands?(commands: BaseBookViewCommandBus): void;
  /** Expose read-only projections of this view. */
  public registerQueries?(queries: QueryRegistry): void;
  /** Expose snapshots and subscriptions to this view's state. */
  public registerObservations?(observations: ObservationRegistry): void;
  /** Initialize the view after presentation contributions have been registered. */
  public initialize?(context: BaseViewSetupContext): void;
  /** Start event processing once all BaseBook views are initialized. */
  public start?(context: BaseViewSetupContext): void;
  /** Update local geometry and distinguish size changes from regular refreshes. */
  public updateViewport?(size: RenderViewportSize, resized: boolean): void;
  /** Contribute the view's clipped render nodes for the current viewport. */
  public renderLayer?(viewport: BaseBookViewport): Omit<ViewportLayer, 'key'>;
  /** Release registrations and resources owned by this presentation. */
  public destroyView?(): void;
}

/** Constructor selected once per independent presentation. */
export type BaseViewImplementation = PluginImplementation<BaseView>;
