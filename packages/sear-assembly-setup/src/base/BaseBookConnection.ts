import type { BaseCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Only public dispatch, reads and subscriptions cross the BaseBook presentation boundary. */
export class BaseBookConnection {
  /** Identifies the borrowed book connection in the presentation container. */
  public static readonly symbol = Symbol.for('BaseBookConnection');
  /** Dispatches edits and navigation actions to the owning book. */
  public readonly commands: Pick<BaseCommandBus, 'run'>;
  /** Reads book state without exposing query registration. */
  public readonly queries: Pick<QueryRegistry, 'run'>;
  /** Subscribes to book changes for the lifetime of the mount. */
  public readonly observations: Pick<ObservationRegistry, 'subscribe'>;

  /** Binds the three public methods and discards other properties of the supplied object. */
  public constructor({ commands, queries, observations }: BaseBookConnection) {
    this.commands = Object.freeze({ run: commands.run.bind(commands) });
    this.queries = Object.freeze({ run: queries.run.bind(queries) });
    this.observations = Object.freeze({ subscribe: observations.subscribe.bind(observations) });
    Object.freeze(this);
  }
}
