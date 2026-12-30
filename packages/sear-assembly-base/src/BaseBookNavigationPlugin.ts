import { defineCommand } from '@searsuite/sear-foundation-common';
import { type BaseCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { SearError } from '@searsuite/sear-foundation-error';
import { isBaseTableOTOperation } from '@searsuite/sear-domain-ot';
import { BasePlugin, type BasePluginRuntimeContext } from './BasePlugin';
import { BaseDocumentPlugin } from './BaseDocumentPlugin';
import {
  type BaseNavigation,
  type BaseNavigationTable,
  BaseNavigationObservation,
  ReadBaseNavigationQuery,
  ReadBaseNavigationSchemaQuery,
  SelectBaseTableCommand,
  SelectBaseViewCommand,
  ToggleBaseTableCommand,
} from './BaseNavigation';

const refresh = defineCommand<'base', void, void>('base.navigation.refresh');

/** Keeps stable selections across schema edits without publishing navigation as document OT. */
@Injectable()
export class BaseBookNavigationPlugin extends BasePlugin<null> {
  public static readonly symbol = Symbol.for('BaseBookNavigationPlugin');
  readonly #ownerKey: BaseDocumentPlugin['key'];
  readonly #selection = new Map<string, string>();
  readonly #collapsed = new Set<string>();
  readonly #listeners = new Set<(snapshot: BaseNavigation) => void>();
  #schema: readonly BaseNavigationTable[] = [];
  readonly #queries: QueryRegistry;
  #snapshot: BaseNavigation = { tableId: null, viewId: null, tables: [] };
  #unsubscribe?: () => void;

  public constructor(
    @Inject(BaseDocumentPlugin.symbol) owner: BaseDocumentPlugin,
    @Inject(QueryRegistry.symbol) queries: QueryRegistry,
  ) {
    super({ key: new PluginKey('BaseBookNavigation'), state: null });
    this.#ownerKey = owner.key;
    this.#queries = queries;
  }

  public apply(): null {
    return null;
  }

  public registerCommands(commands: BaseCommandBus): void {
    const publish = (tableId: string | null) => {
      this.#snapshot = {
        tableId,
        viewId: tableId ? this.#selection.get(tableId) ?? null : null,
        tables: this.#schema.map((table) => ({ ...table, expanded: !this.#collapsed.has(table.id) })),
      };
      const snapshot = this.#snapshot;
      for (const listener of [...this.#listeners]) {
        // A listener may synchronously dispatch a newer selection.
        if (this.#snapshot !== snapshot) break;
        if (this.#listeners.has(listener)) listener(snapshot);
      }
    };
    commands.register(refresh, () => {
      this.#schema = this.#queries.run(ReadBaseNavigationSchemaQuery, undefined);
      const tables = new Set(this.#schema.map((table) => table.id));
      for (const id of this.#collapsed) if (!tables.has(id)) this.#collapsed.delete(id);
      for (const id of this.#selection.keys()) if (!tables.has(id)) this.#selection.delete(id);
      for (const table of this.#schema) {
        const current = this.#selection.get(table.id);
        if (!table.views.some((view) => view.id === current)) {
          if (table.views.length) this.#selection.set(table.id, table.views[0].id);
          else this.#selection.delete(table.id);
        }
      }
      const { tableId } = this.#snapshot;
      publish(tableId && tables.has(tableId) ? tableId : this.#schema[0]?.id ?? null);
    });
    const requireTable = (tableId: string) => {
      const table = this.#schema.find((item) => item.id === tableId);
      if (!table) throw new SearError('Unknown Base table.', { tableId });
      return table;
    };
    const select = (tableId: string) => {
      const expanded = this.#collapsed.delete(tableId);
      if (
        !expanded &&
        tableId === this.#snapshot.tableId &&
        (this.#selection.get(tableId) ?? null) === this.#snapshot.viewId
      )
        return;
      publish(tableId);
    };
    commands.register(SelectBaseTableCommand, ({ tableId }) => select(requireTable(tableId).id));
    commands.register(SelectBaseViewCommand, ({ tableId, viewId }) => {
      if (!requireTable(tableId).views.some((view) => view.id === viewId))
        throw new SearError('Unknown Base view.', { tableId, viewId });
      this.#selection.set(tableId, viewId);
      select(tableId);
    });
    commands.register(ToggleBaseTableCommand, ({ tableId }) => {
      requireTable(tableId);
      if (!this.#collapsed.delete(tableId)) this.#collapsed.add(tableId);
      publish(this.#snapshot.tableId);
    });
  }

  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadBaseNavigationQuery, () => this.#snapshot);
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(BaseNavigationObservation, {
      getSnapshot: () => this.#snapshot,
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    });
  }

  public initialize({ runtime }: BasePluginRuntimeContext): void {
    const { commands } = runtime;
    commands.run(refresh, undefined);
    this.#unsubscribe = runtime.subscribeOwner(this.#ownerKey, ({ transactions }) => {
      if (
        transactions.some((tx) =>
          tx.operations.some(
            (op) =>
              isBaseTableOTOperation(op) &&
              (op.action === 'table' ||
                op.action === 'tableName' ||
                op.action === 'view' ||
                (op.action === 'schemaOrder' && (op.p.length === 1 || op.p[2] === 'viewOrder'))),
          ),
        )
      )
        commands.run(refresh, undefined);
    });
  }

  public onEditorDestroy(): void {
    this.#unsubscribe?.();
    this.#listeners.clear();
  }
}
