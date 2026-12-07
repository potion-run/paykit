import type {
  Accepted,
  Delivery,
  EnvelopeJson,
  PolicyKit,
  PolicyStore,
  ProjectionKit,
  ProjectionStore,
  StreamEntry,
  StreamKit,
  StreamMeta,
  StoredViewSnapshot,
  StreamStore,
  StreamWrite,
  ViewEntry,
  ViewKit,
  ViewStore,
} from "@alchemy.run/domain/Platform";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { KeyedLock } from "./KeyedLock.ts";
import {
  asyncOf,
  type SqlAsync,
  type SqlDialect,
  type SqlError,
  type SqlExecutor,
  type SqlValue,
} from "./Sql.ts";
import { BILLING_TABLES, columnIdentifier, tableName, type TableScope } from "./Tables.ts";
import { insertIgnoring, upsertRow } from "./Upsert.ts";

/** What every consumer store needs beyond the executor. */
export interface SqlConsumerOptions {
  /** The consumer's name, as the model declares it. */
  readonly name: string;
  /** Epoch milliseconds, injected so no store has an ambient clock. */
  readonly now: () => number;
  /** How often a live read polls. */
  readonly pollMillis?: number;
  /** The Postgres schema. SQLite ignores it. */
  readonly schema?: string;
  /**
   * The stored rows of one source instance, for a view that fills its own keys.
   * Only a view keyed by the one aggregate it reads receives `catchUp`, and its
   * source is that aggregate, so the platform only has to answer for an
   * aggregate instance's events.
   */
  readonly history?: (
    source: string,
    id: string,
  ) => Effect.Effect<ReadonlyArray<unknown>, SqlError>;
}

const DEFAULT_POLL = 250;

/**
 * How many keys a view remembers as already caught up before it forgets the
 * oldest.
 *
 * The set is only a fast path — "this key already has a snapshot at this
 * generation" — so a miss is safe: the key re-reads its snapshot and marks
 * itself again. Bounding it keeps a long-lived host's per-view memory constant
 * instead of one string per account it has ever served.
 */
export const CAUGHT_UP_CAP = 1024;

interface StoredSnapshot {
  readonly snapshot: StoredViewSnapshot;
  readonly stored: number | undefined;
}

const parse = (json: string | null): unknown => (json === null ? null : JSON.parse(json));

const poll = (interval: number) => Stream.tick(Duration.millis(interval));

const insertIgnore = (dialect: SqlDialect, table: string, names: ReadonlyArray<string>): string =>
  insertIgnoring(dialect, table, names);

/** Upsert one row by its primary key, spelled for the target's dialect. */
const upsert = (
  dialect: SqlDialect,
  table: string,
  names: ReadonlyArray<string>,
  key: ReadonlyArray<string>,
): string => upsertRow(dialect, table, names, key);

const scopeOf = (options: SqlConsumerOptions, dialect: SqlDialect): TableScope => ({
  dialect,
  schema: options.schema,
});

/**
 * A view's durable state: its snapshot, the entries it emitted and the input
 * log it dedupes by. Every row is a fold of `billing_event`, so dropping the
 * table and replaying the log is always allowed.
 *
 * `receive` drops a delivery already in the input log by `(source, seq)`,
 * applies the rest through `kit.apply`, writes the snapshot, the entries and
 * the input rows in one `atomic` unit, then delivers downstream — so a crash
 * between the write and the delivery replays rather than skips.
 *
 * @primitive
 */
export const SqlViewStore = (
  executor: SqlExecutor,
  options: SqlConsumerOptions,
): Effect.Effect<{
  store: ViewStore;
  bind: (kit: ViewKit) => ViewStore;
  /** Diagnostics for a test; not part of the `ViewStore` the kernel binds. */
  readonly diagnostics: {
    /** How many keys currently hold a lock entry. */
    readonly lockSize: () => number;
    /** How many keys the catch-up fast path currently remembers. */
    readonly caughtUpSize: () => number;
  };
}> =>
  Effect.sync(() => {
    const sql: SqlAsync = asyncOf(executor);
    const table = (logical: string) => tableName(logical, scopeOf(options, executor.dialect));
    const column = (name: string) => columnIdentifier(name, executor.dialect);
    const state = table(BILLING_TABLES.viewState);
    const entry = table(BILLING_TABLES.viewEntry);
    const input = table(BILLING_TABLES.viewInput);
    const outbox = table(BILLING_TABLES.viewOutbox);
    const pollMillis = options.pollMillis ?? DEFAULT_POLL;
    const view = options.name;

    // A key's fold is single-writer. The lock also keeps a lazy key's catch-up
    // from racing the live delivery that happens to arrive while it reads its
    // source: both would read the same snapshot and the later write would drop
    // the other's events. The lock drops an entry once no fiber holds or waits
    // on it, so a host that serves every account does not grow a semaphore per
    // account.
    const locks = KeyedLock();

    const withKey = <A, E, R>(key: string, effect: Effect.Effect<A, E, R>) =>
      locks.withKey(key, effect);

    /** A key whose catch-up this process has already performed. */
    const caughtUp = new Set<string>();

    const rememberCaughtUp = (marker: string): void => {
      caughtUp.add(marker);

      if (caughtUp.size <= CAUGHT_UP_CAP) return;
      // Insertion order is the eviction order; re-marking a present key does
      // not move it, so the oldest marker is the one deleted.
      const oldest = caughtUp.values().next().value;

      if (oldest !== undefined) caughtUp.delete(oldest);
    };

    const readSnapshot = (key: string, generation: number) =>
      Effect.map(
        sql.get<{
          generation: number | string;
          version: number | string;
          seq: number | string;
          checkpoints: string;
          state: string | null;
        }>(
          `SELECT generation, version, seq, checkpoints, state FROM ${state} WHERE ${column("view")} = ? AND ${column("key")} = ?`,
          [view, key],
        ),
        (row): StoredSnapshot => {
          const stored = row === undefined ? undefined : Number(row.generation);

          // A key built by an earlier generation starts over: its rows describe
          // a fold this code no longer produces.
          if (row === undefined || stored !== generation) {
            return {
              snapshot: { state: null, version: 0, checkpoints: {}, seq: 0, generation },
              stored,
            };
          }

          // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
          return {
            snapshot: {
              state: parse(row.state) as never,
              version: Number(row.version),
              checkpoints: JSON.parse(row.checkpoints) as never,
              seq: Number(row.seq),
              generation,
            },
            stored,
          };
        },
      );

    /**
     * The version `readSnapshot` would report for this generation, without
     * decoding the snapshot. A missing row and a row from another generation
     * are both version 0, exactly as `readSnapshot` describes them.
     */
    const storedVersion = (key: string, generation: number) =>
      Effect.map(
        sql.get<{ version: number | string }>(
          `SELECT version FROM ${state} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation = ?`,
          [view, key, generation],
        ),
        (row) => (row === undefined ? 0 : Number(row.version)),
      );

    const storedGeneration = (key: string) =>
      Effect.map(
        sql.get<{ generation: number | string }>(
          `SELECT generation FROM ${state} WHERE ${column("view")} = ? AND ${column("key")} = ?`,
          [view, key],
        ),
        (row) => (row === undefined ? undefined : Number(row.generation)),
      );

    // One query per source per 200 candidate sequences, so a batch costs a
    // handful of reads instead of one per delivery. The chunk keeps the bound
    // variable count well under SQLite's 999 limit and is deterministic.
    const APPLIED_CHUNK = 200;

    const appliedSequences = (
      key: string,
      source: string,
      sequences: ReadonlyArray<number>,
      generation: number,
    ) =>
      Effect.gen(function* () {
        const applied = new Set<number>();

        for (let start = 0; start < sequences.length; start += APPLIED_CHUNK) {
          const chunk = sequences.slice(start, start + APPLIED_CHUNK);
          const placeholders = chunk.map(() => "?").join(", ");

          const rows = yield* sql.query<{ source_seq: number | string }>(
            `SELECT source_seq FROM ${input} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation = ? AND source = ? AND source_seq IN (${placeholders})`,
            [view, key, generation, source, ...chunk],
          );

          for (const row of rows) applied.add(Number(row.source_seq));
        }

        return applied;
      });

    const write = (
      key: string,
      before: StoredViewSnapshot,
      after: StoredViewSnapshot,
      entries: ReadonlyArray<ViewEntry>,
      applied: ReadonlyArray<Delivery>,
      downstream: ReadonlyArray<Delivery>,
      generation: number,
    ) =>
      sql.atomic(
        Effect.gen(function* () {
          // A rebuilt key starts from an empty fold. Entries and inputs written
          // by the previous generation are no longer part of it, so remove them
          // in the same unit that writes the first new row. Without this a
          // generation that emits fewer entries than its predecessor would keep
          // serving the tail of the old one. An update inside one generation
          // has nothing to clear, so it issues no delete at all. The generation
          // is read here, inside the unit, so a concurrent rebuild cannot leave
          // the old generation's rows behind.
          const previous = yield* storedGeneration(key);

          if (previous !== undefined && previous !== generation) {
            yield* sql.write(
              `DELETE FROM ${entry} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation <> ?`,
              [view, key, generation],
            );
            yield* sql.write(
              `DELETE FROM ${input} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation <> ?`,
              [view, key, generation],
            );
            // A pending downstream delivery from the old fold would describe an
            // entry the new generation no longer has. Drop it; the rebuild
            // emits its own.
            yield* sql.write(
              `DELETE FROM ${outbox} WHERE ${column("view")} = ? AND ${column("key")} = ?`,
              [view, key],
            );
          }

          for (const delivery of applied) {
            yield* sql.write(
              insertIgnore(executor.dialect, input, [
                "view",
                "key",
                "source",
                "source_seq",
                "generation",
              ]),
              [view, key, delivery.source, delivery.seq, generation],
            );
          }

          yield* sql.write(
            upsert(
              executor.dialect,
              state,
              ["view", "key", "generation", "version", "seq", "checkpoints", "state"],
              ["view", "key"],
            ),
            [
              view,
              key,
              generation,
              after.version,
              after.seq,
              JSON.stringify(after.checkpoints),
              before.state === null && after.state === null ? null : JSON.stringify(after.state),
            ],
          );

          for (const emitted of entries) {
            yield* sql.write(
              upsert(
                executor.dialect,
                entry,
                ["view", "key", "generation", "seq", "event", "envelope", "state"],
                ["view", "key", "seq"],
              ),
              [
                view,
                key,
                generation,
                emitted.seq,
                JSON.stringify(emitted.event),
                JSON.stringify(emitted.envelope),
                JSON.stringify(emitted.state),
              ],
            );
          }

          // The deliveries this commit emits are in the same unit as the
          // entries that produced them. A retry of the *input* delivery will
          // not produce them again, so they must survive the process.
          for (const delivery of downstream) {
            yield* sql.write(
              `INSERT INTO ${outbox} (${column("view")}, ${column("key")}, entry_seq, delivery) VALUES (?, ?, ?, ?)`,
              [view, key, after.seq, JSON.stringify(delivery)],
            );
          }
        }),
      );

    let kit: ViewKit | undefined;

    // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
    const entries = (key: string, generation: number, after?: number) =>
      Effect.map(
        sql.query<{
          seq: number | string;
          event: string;
          envelope: string;
          state: string;
        }>(
          after === undefined
            ? `SELECT seq, event, envelope, state FROM ${entry} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation = ? ORDER BY seq ASC`
            : `SELECT seq, event, envelope, state FROM ${entry} WHERE ${column("view")} = ? AND ${column("key")} = ? AND generation = ? AND seq > ? ORDER BY seq ASC`,
          after === undefined ? [view, key, generation] : [view, key, generation, after],
        ),
        (rows) =>
          rows.map((row): ViewEntry => ({
            seq: Number(row.seq),
            event: parse(row.event) as never,
            envelope: parse(row.envelope) as never,
            state: parse(row.state) as never,
          })),
      );

    /** Apply deliveries to one key, deduping against its committed input log. */
    const applyBatch = (key: string, deliveries: ReadonlyArray<Delivery>) =>
      Effect.gen(function* () {
        const bound = kit;

        if (bound === undefined) return yield* Effect.die("view store used before it was built");
        const generation = bound.generation;

        // A delivery routed to an earlier generation belongs to a rebuild that
        // no longer exists. Absent means generation 0, not "any generation":
        // a stale row committed before a version bump carries no suffix and
        // must not be folded into the rebuilt fold.
        const matching = deliveries.filter(
          (delivery) => (delivery.target.generation ?? 0) === generation,
        );

        if (matching.length === 0) return;
        const { snapshot } = yield* readSnapshot(key, generation);
        // Dedupe before applying: at-least-once delivery means the same event
        // can arrive twice, and a view that applied both would double it. The
        // committed input log answers for earlier batches; a batch can also
        // carry the same delivery twice, which no row has recorded yet.
        const candidates: Array<Delivery> = [];
        const seen = new Set<string>();

        for (const delivery of matching) {
          const identity = `${delivery.source}:${delivery.seq}`;

          if (seen.has(identity)) continue;
          seen.add(identity);
          candidates.push(delivery);
        }

        // The committed input log is read once per source, not once per
        // delivery. Grouping preserves the batch's order, so `fresh` does too.
        const bySource = new Map<string, Array<number>>();

        for (const delivery of candidates) {
          const sequences = bySource.get(delivery.source);

          if (sequences === undefined) bySource.set(delivery.source, [delivery.seq]);
          else sequences.push(delivery.seq);
        }

        const recorded = new Set<string>();

        for (const [source, sequences] of bySource) {
          const found = yield* appliedSequences(key, source, sequences, generation);

          for (const seq of found) recorded.add(`${source}:${seq}`);
        }

        const fresh = candidates.filter(
          (delivery) => !recorded.has(`${delivery.source}:${delivery.seq}`),
        );

        if (fresh.length === 0) {
          // The input was already applied, but its downstream deliveries may
          // still be pending from a crash after the commit. Finish them.
          yield* drainOutbox(key);

          return;
        }

        const applied = yield* bound.apply(key, snapshot, fresh);

        if (applied.changed) {
          yield* write(
            key,
            snapshot,
            applied.snapshot,
            applied.entries,
            fresh,
            applied.downstream,
            generation,
          );
        }

        yield* drainOutbox(key);
      }).pipe(Effect.orDie);

    /** Deliver what a committed fold emitted, then remove it from the outbox. */
    const drainOutbox = (key: string) =>
      Effect.gen(function* () {
        const bound = kit;

        if (bound === undefined) return yield* Effect.die("view store used before it was built");

        while (true) {
          const pending = yield* sql.query<{ seq: number | string; delivery: string }>(
            `SELECT seq, delivery FROM ${outbox}
             WHERE ${column("view")} = ? AND ${column("key")} = ? AND delivered_at IS NULL ORDER BY seq ASC LIMIT 100`,
            [view, key],
          );

          if (pending.length === 0) return;

          for (const row of pending) {
            // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
            yield* bound.deliver(JSON.parse(row.delivery) as Delivery);
            // After the target accepted it. A crash before this line redelivers
            // a delivery the target dedupes by `(source, seq)`.
            yield* sql.write(`DELETE FROM ${outbox} WHERE seq = ?`, [row.seq]);
          }
        }
      }).pipe(Effect.orDie);

    /**
     * A view keyed by its one aggregate fills each key itself before answering
     * (a lazy view, or a view whose version was bumped and is rebuilt in place).
     * Its source rows are read from the log; `kit.history` routes them to the
     * key exactly as a rebuild would.
     */
    const ensureCaughtUp = (key: string) =>
      Effect.gen(function* () {
        const bound = kit;

        if (bound === undefined) return yield* Effect.die("view store used before it was built");
        const catchUp = bound.catchUp;

        if (catchUp === undefined) return;
        const marker = `${bound.generation}:${key}`;

        if (caughtUp.has(marker)) return;

        const generation = bound.generation;
        const { snapshot, stored } = yield* readSnapshot(key, generation);

        if (stored === generation && snapshot.version > 0) {
          rememberCaughtUp(marker);

          return;
        }

        const rows =
          options.history === undefined ? [] : yield* options.history(catchUp.source, key);

        if (rows.length > 0) {
          const routed = yield* bound.history(bound.target, catchUp.source, key, rows);
          yield* applyBatch(
            key,
            routed.flatMap((row) => row.deliveries),
          );
        }

        rememberCaughtUp(marker);
      }).pipe(Effect.orDie);

    const store: ViewStore = {
      receive: (key, deliveries) =>
        withKey(
          key,
          Effect.gen(function* () {
            yield* ensureCaughtUp(key);
            yield* applyBatch(key, deliveries);
          }),
        ),

      read: (key) =>
        withKey(
          key,
          Effect.gen(function* () {
            const bound = kit;

            if (bound === undefined)
              return yield* Effect.die("view store used before it was built");
            yield* ensureCaughtUp(key);
            // A read makes progress on anything a crash left in the outbox,
            // so a key nobody writes to again is not stuck waiting for a send.
            yield* drainOutbox(key);

            return (yield* readSnapshot(key, bound.generation)).snapshot;
          }),
        ).pipe(Effect.orDie),

      // A Stream is a value; its cursor must not outlive a run.
      changes: (key) =>
        Stream.unwrap(
          Effect.sync(() => {
            // Per subscriber: the version it last emitted. An idle tick reads
            // one small column and skips the snapshot; only a moved version
            // pays for the row, whose parse is what the old `changesWith` then
            // dropped.
            let last: number | undefined;

            return poll(pollMillis).pipe(
              Stream.mapEffect(() =>
                withKey(
                  key,
                  Effect.gen(function* () {
                    const bound = kit;

                    if (bound === undefined)
                      return yield* Effect.die("view store used before it was built");
                    yield* ensureCaughtUp(key);
                    const version = yield* storedVersion(key, bound.generation);

                    if (version === last) return undefined;
                    const snapshot = (yield* readSnapshot(key, bound.generation)).snapshot;

                    last = snapshot.version;

                    return snapshot;
                  }),
                ),
              ),
              Stream.filter((snapshot): snapshot is StoredViewSnapshot => snapshot !== undefined),
              Stream.orDie,
            );
          }),
        ),

      list: (key) =>
        withKey(
          key,
          Effect.gen(function* () {
            const bound = kit;

            if (bound === undefined)
              return yield* Effect.die("view store used before it was built");
            yield* ensureCaughtUp(key);
            yield* drainOutbox(key);

            return yield* entries(key, bound.generation);
          }),
        ).pipe(Effect.orDie),

      tail: (key, after) => {
        let seen = after;

        return Stream.fromEffect(
          withKey(
            key,
            Effect.gen(function* () {
              const bound = kit;

              if (bound === undefined)
                return yield* Effect.die("view store used before it was built");
              yield* ensureCaughtUp(key);
            }),
          ),
        ).pipe(
          Stream.flatMap(() =>
            poll(pollMillis).pipe(
              Stream.mapEffect(() =>
                Effect.gen(function* () {
                  const bound = kit;

                  if (bound === undefined)
                    return yield* Effect.die("view store used before it was built");
                  const rows = yield* entries(key, bound.generation, seen);

                  if (rows.length > 0) seen = rows[rows.length - 1]!.seq;

                  return rows;
                }),
              ),
              Stream.flatMap((rows) => Stream.fromIterable(rows)),
              Stream.orDie,
            ),
          ),
        );
      },
    };

    return {
      store,
      bind: (built: ViewKit) => {
        kit = built;

        return store;
      },
      /**
       * Diagnostics for a test: how many keys hold a lock entry and how many
       * caught-up markers the view remembers. Neither is part of `ViewStore`,
       * and nothing outside a test reads them.
       */
      diagnostics: {
        lockSize: () => locks.size(),
        caughtUpSize: () => caughtUp.size,
      },
    };
  });

export const SqlProjectionStore = (
  executor: SqlExecutor,
  options: SqlConsumerOptions,
): Effect.Effect<{ store: ProjectionStore; bind: (kit: ProjectionKit) => ProjectionStore }> =>
  Effect.sync(() => {
    const sql: SqlAsync = asyncOf(executor);
    const table = (logical: string) => tableName(logical, scopeOf(options, executor.dialect));
    const column = (name: string) => columnIdentifier(name, executor.dialect);
    const input = table(BILLING_TABLES.projectionInput);
    const cursors = table(BILLING_TABLES.projectionCursor);
    const projection = options.name;

    let kit: ProjectionKit | undefined;

    const drain = (key: string) =>
      Effect.gen(function* () {
        const bound = kit;

        if (bound === undefined) {
          return yield* Effect.die("projection store used before it was built");
        }

        // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
        const pending = yield* Effect.map(
          sql.query<{
            position: number | string;
            delivery: string;
            accepted_at: number | string;
          }>(
            `SELECT position, delivery, accepted_at FROM ${input}
             WHERE projection = ? AND ${column("key")} = ? AND generation = ? AND processed_at IS NULL ORDER BY position ASC`,
            [projection, key, bound.generation],
          ),
          (rows) =>
            rows.map((row): Accepted => ({
              position: Number(row.position),
              at: Number(row.accepted_at),
              delivery: parse(row.delivery) as never,
            })),
        );

        if (pending.length === 0) return;
        yield* bound.run(key, pending);
        const last = pending[pending.length - 1]!.position;
        yield* sql.atomic(
          Effect.gen(function* () {
            yield* sql.write(
              upsert(
                executor.dialect,
                cursors,
                ["projection", "key", "position"],
                ["projection", "key"],
              ),
              [projection, key, last],
            );
            yield* sql.write(
              `UPDATE ${input} SET processed_at = ? WHERE projection = ? AND ${column("key")} = ? AND position <= ?`,
              [options.now(), projection, key, last],
            );
          }),
        );
      });

    const store: ProjectionStore = {
      receive: (delivery) =>
        Effect.gen(function* () {
          const bound = kit;

          if (bound === undefined) {
            return yield* Effect.die("projection store used before it was built");
          }

          // A delivery for another generation's rebuild does not belong here.
          // Absent is generation 0, so a stale delivery from before a version
          // bump is dropped rather than appended to the new log.
          if ((delivery.target.generation ?? 0) !== bound.generation) {
            return;
          }

          yield* sql.atomic(
            Effect.gen(function* () {
              // A rebuilt projection starts a new input log. The old rows and
              // cursor describe a fold this code no longer produces, and the
              // primary key would drop the new generation's delivery for the
              // same `(source, seq)` as a duplicate.
              const existing = yield* sql.get<{ generation: number | string }>(
                `SELECT generation FROM ${input} WHERE projection = ? AND ${column("key")} = ? LIMIT 1`,
                [projection, delivery.key],
              );

              if (existing !== undefined && Number(existing.generation) !== bound.generation) {
                yield* sql.write(
                  `DELETE FROM ${input} WHERE projection = ? AND ${column("key")} = ?`,
                  [projection, delivery.key],
                );
                yield* sql.write(
                  `DELETE FROM ${cursors} WHERE projection = ? AND ${column("key")} = ?`,
                  [projection, delivery.key],
                );
              }

              const last = yield* sql.get<{ position: number | string }>(
                `SELECT COALESCE(MAX(position), 0) AS position FROM ${input} WHERE projection = ? AND ${column("key")} = ?`,
                [projection, delivery.key],
              );

              const next = Number(last?.position ?? 0) + 1;
              // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
              yield* sql.write(
                insertIgnore(executor.dialect, input, [
                  "projection",
                  "key",
                  "source",
                  "source_seq",
                  "generation",
                  "position",
                  "delivery",
                  "accepted_at",
                ]),
                [
                  projection,
                  delivery.key,
                  delivery.source,
                  delivery.seq,
                  bound.generation,
                  next,
                  JSON.stringify(delivery),
                  options.now() as SqlValue,
                ],
              );
            }),
          );
          yield* drain(delivery.key);
        }).pipe(Effect.orDie),

      // What reached the handler, per source stream: the highest `source_seq`
      // whose row is marked processed in the current generation.
      checkpoints: (key) =>
        Effect.gen(function* () {
          const bound = kit;

          if (bound === undefined) {
            return yield* Effect.die("projection store used before it was built");
          }

          const rows = yield* sql.query<{ source: string; seq: number | string }>(
            `SELECT source, MAX(source_seq) AS seq FROM ${input}
             WHERE projection = ? AND ${column("key")} = ? AND generation = ? AND processed_at IS NOT NULL GROUP BY source`,
            [projection, key, bound.generation],
          );

          // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
          return Object.fromEntries(rows.map((row) => [row.source, Number(row.seq)])) as never;
        }).pipe(Effect.orDie),
    };

    return {
      store,
      bind: (built: ProjectionKit) => {
        kit = built;

        return store;
      },
    };
  });

/**
 * A policy's dedupe log. A policy hears every event it is responsible for, at
 * least once and in order per key; this row is what makes the second delivery
 * of one event a no-op instead of a second charge.
 *
 * The handler runs before the row is written, so a crash between them replays
 * the policy — which is safe because every command it sends carries its own
 * command id.
 *
 * @primitive
 */
export const SqlPolicyStore = (
  executor: SqlExecutor,
  options: SqlConsumerOptions,
): Effect.Effect<{ store: PolicyStore; bind: (kit: PolicyKit) => PolicyStore }> =>
  Effect.sync(() => {
    const sql: SqlAsync = asyncOf(executor);
    const seen = tableName(BILLING_TABLES.policySeen, scopeOf(options, executor.dialect));
    const column = (name: string) => columnIdentifier(name, executor.dialect);
    const policy = options.name;

    let kit: PolicyKit | undefined;

    const store: PolicyStore = {
      receive: (delivery) =>
        Effect.gen(function* () {
          const bound = kit;

          if (bound === undefined)
            return yield* Effect.die("policy store used before it was built");

          const already = yield* sql.get<{ one: number }>(
            `SELECT 1 AS one FROM ${seen} WHERE policy = ? AND ${column("key")} = ? AND source = ? AND source_seq = ?`,
            [policy, delivery.key, delivery.source, delivery.seq],
          );

          if (already !== undefined) return;
          yield* bound.run(delivery);
          yield* sql.write(
            insertIgnore(executor.dialect, seen, ["policy", "key", "source", "source_seq"]),
            [policy, delivery.key, delivery.source, delivery.seq],
          );
        }).pipe(Effect.orDie),
    };

    return {
      store,
      bind: (built: PolicyKit) => {
        kit = built;

        return store;
      },
    };
  });

const envelopeOf = (write: StreamWrite): EnvelopeJson => ({
  id: write.commandId,
  stream: write.source,
  seq: write.sourceSeq,
  at: write.at,
  commandId: write.commandId,
  correlationId: write.commandId,
});

/**
 * A keyed, append-only stream. A write whose `origin` is not after the last
 * applied one is a repeat and is dropped, which is what makes a stream safe to
 * feed from an at-least-once producer.
 *
 * @primitive
 */
export const SqlStreamStore = (
  executor: SqlExecutor,
  options: SqlConsumerOptions,
): Effect.Effect<{ store: StreamStore; bind: (kit: StreamKit) => StreamStore }> =>
  Effect.sync(() => {
    const sql: SqlAsync = asyncOf(executor);
    const table = (logical: string) => tableName(logical, scopeOf(options, executor.dialect));
    const column = (name: string) => columnIdentifier(name, executor.dialect);
    const metaTable = table(BILLING_TABLES.streamMeta);
    const entryTable = table(BILLING_TABLES.streamEntry);
    const pollMillis = options.pollMillis ?? DEFAULT_POLL;
    const stream = options.name;

    // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
    const read = (key: string) =>
      Effect.map(
        sql.get<{
          seq: number | string;
          checkpoints: string;
          origin_a: number | string;
          origin_b: number | string;
        }>(
          `SELECT seq, checkpoints, origin_a, origin_b FROM ${metaTable} WHERE stream = ? AND ${column("key")} = ?`,
          [stream, key],
        ),
        (row): StreamMeta =>
          row === undefined
            ? { seq: 0, checkpoints: {}, origin: [0, 0] }
            : {
                seq: Number(row.seq),
                checkpoints: JSON.parse(row.checkpoints) as never,
                origin: [Number(row.origin_a), Number(row.origin_b)],
              },
      );

    const writeMeta = (key: string, meta: StreamMeta) =>
      sql.write(
        upsert(
          executor.dialect,
          metaTable,
          ["stream", "key", "seq", "checkpoints", "origin_a", "origin_b"],
          ["stream", "key"],
        ),
        [stream, key, meta.seq, JSON.stringify(meta.checkpoints), meta.origin[0], meta.origin[1]],
      );

    const after = (origin: readonly [number, number], last: readonly [number, number]): boolean =>
      origin[0] > last[0] || (origin[0] === last[0] && origin[1] > last[1]);

    /**
     * The sequence `read` would report, without decoding the checkpoints. A
     * missing row is sequence 0, exactly as `read` describes it.
     */
    const storedSeq = (key: string) =>
      Effect.map(
        sql.get<{ seq: number | string }>(
          `SELECT seq FROM ${metaTable} WHERE stream = ? AND ${column("key")} = ?`,
          [stream, key],
        ),
        (row) => (row === undefined ? 0 : Number(row.seq)),
      );

    // SAFETY: the row's text is decoded by the consumer's schema; the kernel's generics are erased at this store boundary.
    const entries = (key: string, after?: number) =>
      Effect.map(
        sql.query<{ seq: number | string; event: string; envelope: string }>(
          after === undefined
            ? `SELECT seq, event, envelope FROM ${entryTable} WHERE stream = ? AND ${column("key")} = ? ORDER BY seq ASC`
            : `SELECT seq, event, envelope FROM ${entryTable} WHERE stream = ? AND ${column("key")} = ? AND seq > ? ORDER BY seq ASC`,
          after === undefined ? [stream, key] : [stream, key, after],
        ),
        (rows) =>
          rows.map((row): StreamEntry => ({
            seq: Number(row.seq),
            event: parse(row.event) as never,
            envelope: parse(row.envelope) as never,
          })),
      );

    const store: StreamStore = {
      append: (key, write) =>
        sql
          .atomic(
            Effect.gen(function* () {
              const current = yield* read(key);

              if (!after(write.origin, current.origin)) return;
              let seq = current.seq;

              for (const event of write.events) {
                seq += 1;
                yield* sql.write(
                  upsert(
                    executor.dialect,
                    entryTable,
                    ["stream", "key", "seq", "event", "envelope"],
                    ["stream", "key", "seq"],
                  ),
                  [stream, key, seq, JSON.stringify(event), JSON.stringify(envelopeOf(write))],
                );
              }

              yield* writeMeta(key, {
                seq,
                checkpoints: current.checkpoints,
                origin: write.origin,
              });
            }),
          )
          .pipe(Effect.orDie),

      advance: (key, checkpoints) =>
        Effect.gen(function* () {
          const current = yield* read(key);
          const merged = { ...current.checkpoints };

          for (const [source, seq] of Object.entries(checkpoints)) {
            merged[source] = Math.max(merged[source] ?? 0, seq);
          }

          yield* writeMeta(key, { ...current, checkpoints: merged });
        }).pipe(Effect.orDie),

      read: (key) => read(key).pipe(Effect.orDie),

      // A Stream is a value; its cursor must not outlive a run.
      changes: (key) =>
        Stream.unwrap(
          Effect.sync(() => {
            // Per subscriber: the sequence it last emitted. An idle tick reads
            // one integer rather than parsing the meta row, and `advance`
            // moving only checkpoints keeps moving `seq` not at all — the same
            // value the old `changesWith` kept.
            let last: number | undefined;

            return poll(pollMillis).pipe(
              Stream.mapEffect(() =>
                Effect.gen(function* () {
                  const seq = yield* storedSeq(key);

                  if (seq === last) return undefined;
                  const meta = yield* read(key);

                  last = meta.seq;

                  return meta;
                }).pipe(Effect.orDie),
              ),
              Stream.filter((meta): meta is StreamMeta => meta !== undefined),
            );
          }),
        ),

      list: (key) => entries(key).pipe(Effect.orDie),

      tail: (key, after) => {
        let seen = after;

        return poll(pollMillis).pipe(
          Stream.mapEffect(() =>
            Effect.map(entries(key, seen), (rows) => {
              if (rows.length > 0) seen = rows[rows.length - 1]!.seq;

              return rows;
            }),
          ),
          Stream.flatMap((rows) => Stream.fromIterable(rows)),
          Stream.orDie,
        );
      },
    };

    return { store, bind: (_kit: StreamKit) => store };
  });
