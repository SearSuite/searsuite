import { defineQuery, PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey, PresentationContributions, PresentationPlugin, type PresentationContribution, runOutsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** Only metadata is returned to menus. Each invocation rechecks the active owner. */
export interface ActionDescriptor extends PresentationContribution {
  /** Localized display text resolved when the descriptor was read. */
  readonly label: string;
  /** Optional group used to filter an action list. */
  readonly group?: string;
  /** Optional icon identifier understood by the host. */
  readonly icon?: string;
  /** Whether the active feature can execute this action. */
  readonly enabled: boolean;
  /** Current toggle state for checkable controls. */
  readonly checked?: boolean;
}

/** The feature supplies a localized label, read-only predicates and its typed command dispatch. */
export interface ActionContribution extends PresentationContribution {
  /** Localized text or a function that resolves it when a control reads the action. */
  readonly label: string | (() => string);
  /** Optional group used to place this action in a menu or toolbar. */
  readonly group?: string;
  /** Optional icon identifier to pass to the host. */
  readonly icon?: string;
  /** Control visibility and eligibility for lookup by key. */
  readonly when?: () => boolean;
  /** Check execution eligibility when describing and invoking the action. */
  readonly enabled?: () => boolean;
  /** Read the current state of a toggle action. */
  readonly checked?: () => boolean;
  /** Dispatch the feature's command and return false if it declines to act. */
  readonly run: () => boolean | void;
}

/** Lists visible named actions, optionally in one group. Symbol keys stay private to their mount. */
export const ReadPresentationActionsQuery = defineQuery<string | undefined, readonly ActionDescriptor[]>('presentation.actions.read');
/** Executes an action by identity without exposing handlers to callers. */
export const InvokeActionCommand = defineCommand<'presentation', ActionDescriptor['key'], boolean>('presentation.action.invoke');

/** Shared by command controls, menus and shortcuts within one mounted surface. */
@Injectable()
export class ActionPlugin extends PresentationPlugin {
  /** DI token for the editor-local ActionPlugin. */
  public static readonly symbol = Symbol.for('ActionPlugin');
  readonly #actions = new PresentationContributions<ActionContribution>();
  readonly #commands: PresentationCommandBus;

  /** Bind action invocation to this presentation's command bus. */
  public constructor(@Inject(PresentationCommandBus.symbol) commands: PresentationCommandBus) {
    super(new PluginKey('ActionPlugin'));
    this.#commands = commands;
  }

  protected onInitialize(): () => void {
    const release = this.#commands.register(InvokeActionCommand, (key) => {
      const action = this.#find(key);
      if (!action || !runOutsideCommandExecution(() => action.enabled?.() ?? true)) return false;
      return action.run() !== false;
    });
    return () => {
      this.#actions.clear();
      release();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#actions.enforceRegistrationBoundary(assertWrite);
  }

  /** Add a feature action until the returned cleanup runs. */
  public register(action: ActionContribution): () => void {
    if (this.disposed || typeof action.run !== 'function' ||
      (typeof action.label !== 'function' && !action.label?.trim()))
      throw new SearError('Invalid presentation action.', { key: String(action.key) });
    return this.#actions.register(action);
  }

  /** Invoke a visible action by key after rechecking whether it is enabled. */
  public invoke(key: ActionDescriptor['key']): boolean {
    return !this.disposed && this.#commands.run(InvokeActionCommand, key).result;
  }

  /** Return a visible action's current descriptor, including actions with private symbol keys. */
  public read(key: ActionDescriptor['key']): ActionDescriptor | undefined {
    const action = this.#find(key);
    return action && this.#describe(action);
  }

  /** List visible string-keyed actions in priority order, optionally within a group. */
  public list(group?: string): readonly ActionDescriptor[] {
    return runOutsideCommandExecution(() => this.#actions.ordered
      .filter((item) => typeof item.key === 'string' && (group === undefined || group === item.group) && (item.when?.() ?? true))
      .map((item) => this.#describe(item)));
  }

  #find(key: ActionDescriptor['key']): ActionContribution | undefined {
    return runOutsideCommandExecution(() => this.#actions.ordered.find((item) => item.key === key && (item.when?.() ?? true)));
  }

  #describe(item: ActionContribution): ActionDescriptor {
    return runOutsideCommandExecution(() => Object.freeze({
      key: item.key,
      priority: item.priority,
      label: typeof item.label === 'function' ? item.label() : item.label,
      enabled: item.enabled?.() ?? true,
      ...(item.group !== undefined ? { group: item.group } : {}),
      ...(item.icon !== undefined ? { icon: item.icon } : {}),
      ...(item.checked ? { checked: item.checked() } : {}),
    }));
  }
}
