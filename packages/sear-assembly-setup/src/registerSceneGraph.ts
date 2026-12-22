import { Scope, type Container } from '@searsuite/sear-foundation-di';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { DataStorage, MapDataStorageFactory } from '@searsuite/sear-foundation-storage';
import {
  DirtyTree,
  FrameDirtyTracker,
  HitColorRegistry,
  QuadTreeFactory,
  SceneGraph,
  Tree,
  type Node,
  type NodeProperties,
  type RenderNodeKey,
} from '@searsuite/sear-render-node';

/** Registers the scene, spatial index and dirty tracking used by all visual editors. */
export function registerSceneGraph<T extends NodeProperties>(
  container: Container,
  bounds: PositionRectProps,
): SceneGraph<T> {
  container.registerFactory(
    Tree.symbol,
    () => new QuadTreeFactory().create(new PositionRect(bounds.x, bounds.y, bounds.width, bounds.height), 16),
    Scope.Singleton,
  );
  container.registerFactory(
    DirtyTree.symbol,
    () => new QuadTreeFactory().create(new PositionRect(0, 0, 0, 0), 16),
    Scope.Singleton,
  );
  container.registerFactory(
    FrameDirtyTracker.symbol,
    () => new FrameDirtyTracker(container.resolve(DirtyTree.symbol)),
    Scope.Singleton,
  );
  container.registerFactory<DataStorage<RenderNodeKey, Node<T>>>(
    DataStorage.symbol,
    () => new MapDataStorageFactory<RenderNodeKey, Node<T>>().create(),
    Scope.Singleton,
  );
  container.register(HitColorRegistry.symbol, HitColorRegistry, Scope.Singleton);
  const stage = new SceneGraph<T>(container);
  container.registerInstance(SceneGraph.symbol, stage);
  return stage;
}
