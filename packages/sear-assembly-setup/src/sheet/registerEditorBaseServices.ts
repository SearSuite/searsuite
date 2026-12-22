import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { DataEngine } from '@searsuite/sear-domain-state';

import { SheetLifecycleCoordinator, SheetViewportResizeController } from '@searsuite/sear-assembly-core';

import { Scope, type Container } from '@searsuite/sear-foundation-di';

import { type SceneGraph } from '@searsuite/sear-render-node';
import { registerSceneGraph } from '../registerSceneGraph';

import { SheetDataEngine } from '@searsuite/sear-domain-sheet';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Base service instances created before runtime adapters and plugins are wired. */
export interface EditorBaseServices {
  /** Configuration engine registered in the DI container. */
  readonly configEngine: ConfigEngine;
  /** Sheet data engine registered under the abstract DataEngine token. */
  readonly dataEngine: SheetDataEngine;
  /** Scene graph that owns plugin render nodes. */
  readonly stage: SceneGraph<CellProperties>;
}

/**
 * Registers core editor base services into the DI container.
 * @param container - Assembly DI container.
 * @param adapters - Platform adapters supplied by the host.
 * @param viewport - Initial viewport dimensions used to size spatial indexes.
 * @returns The concrete base service instances created by this function.
 */
export function registerEditorBaseServices(
  container: Container,
  viewport: { width: number; height: number },
): EditorBaseServices {
  const configEngine = container.resolve<ConfigEngine>(ConfigEngine.symbol);
  const dataEngine = container.resolve<SheetDataEngine>(DataEngine.symbol);
  container.register(SheetLifecycleCoordinator.symbol, SheetLifecycleCoordinator, Scope.Singleton);
  container.register(SheetViewportResizeController.symbol, SheetViewportResizeController, Scope.Singleton);
  container
    .resolve<SheetLifecycleCoordinator>(SheetLifecycleCoordinator.symbol)
    .register(container.resolve<SheetViewportResizeController>(SheetViewportResizeController.symbol));
  const stage = registerSceneGraph<CellProperties>(container, { x: 0, y: 0, ...viewport });
  return { configEngine, dataEngine, stage };
}
