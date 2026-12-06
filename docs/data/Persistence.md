# Persistence

FocusDesktop uses one local relational database. The write model and the read
model share the database but use separate tables and responsibilities. The
diagram source is [`Persistence.puml`](Persistence.puml); the rendered view is
[`Persistence.svg`](Persistence.svg).

## 1. Storage choice

| Concern | MVP choice |
|---|---|
| Engine | H2 in embedded/file mode. |
| Location | User application-data directory, never the repository. |
| Access | Spring Data JPA/Hibernate; explicit migrations. |
| Transactions | One transaction per write use case; domain events are stored in a durable outbox atomically with the write. |
| Read models | Projection tables updated asynchronously from the durable outbox. |

SQLite is a future option; see [ADR-005](../decisions/ADR-005-H2VsSQLite.md).

## 2. Write-side tables

### `focus_session`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | `SessionId`. |
| `session_type` | VARCHAR(20) | `WORK`, `SHORT_BREAK`, `LONG_BREAK`. |
| `project_name` | VARCHAR(120) | Required trimmed session label; immutable after start. |
| `state` | VARCHAR(32) | `IDLE`, `RUNNING`, `PAUSED`, `WAITING_FOR_NEXT_INTERVAL`, `COMPLETED`, `ABANDONED`. |
| `started_at`, `ended_at` | TIMESTAMP | UTC. |
| `planned_seconds`, `actual_seconds` | BIGINT | Planned and recorded focus duration. |
| `settings_snapshot` | CLOB/JSON | Immutable `SessionSettings` snapshot. |
| `active_slot` | SMALLINT, nullable | `1` for an active session; unique across the table to enforce one active session. |
| `study_material_id` | UUID FK, nullable | Phase 3 only. |
| `created_at`, `updated_at` | TIMESTAMP | Audit columns. |
| `version` | BIGINT | JPA optimistic version; stale concurrent writes are rejected. |

Indexes: `(state)` for active-session recovery, `(started_at)` for history, and
a unique constraint on `active_slot` for the single-active-session invariant.
Recovery queries include `RUNNING`, `PAUSED` and
`WAITING_FOR_NEXT_INTERVAL` sessions.

### `session_interval`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | `IntervalId`. |
| `session_id` | UUID FK | Owning session. |
| `sequence_no` | INT | Order within the session. |
| `interval_type` | VARCHAR(20) | Work or break type. |
| `state` | VARCHAR(20) | `PENDING`, `RUNNING`, `COMPLETED`, `SKIPPED`. |
| `planned_seconds`, `actual_seconds` | BIGINT | Durations. |
| `started_at`, `ended_at`, `paused_at` | TIMESTAMP | UTC; `paused_at` is nullable. |
| `remaining_seconds` | BIGINT | Remaining time at pause; pending intervals start with their full planned duration. |

Unique index: `(session_id, sequence_no)`.

`paused_at` and `remaining_seconds` preserve the current interval across
application restarts. A pending interval stores its full planned duration as
remaining time; the first start sets `started_at` and clears `paused_at`.
At pause, elapsed seconds are added to `actual_seconds` and remaining time is
stored. Resume starts a new running segment from that remaining time. Stopping
while paused adds no further elapsed time.

The MVP history query reads a lightweight projection of terminal
`focus_session` rows (including `project_name` and `actual_seconds`) with a
count query for pagination. It does not fetch `session_interval` rows or need
a separate materialized history table.

### `blocking_policy` and `blocking_rule`

FST-048 migration V5 creates the persisted policy and rule tables.
The [API reference](../api/RESTAndWebSocket.md#5-blocking-rules-phase-2) owns the wire contract.

FST-051 migration V12 extends `match_kind` with `APPLICATION_ID` for namespaced
bundle/package IDs. Existing rows and canonical target keys are preserved.
Multi-add locks the policy once and saves the complete validated batch in
one transaction; catalog discovery itself has no database table.

- `blocking_policy`: UUID PK, non-null singleton slot constrained to `1` and
  unique, version and UTC created/updated timestamps. Seed UUID
  `00000000-0000-0000-0000-000000000001` with no rules through Flyway; do not
  lazily create the policy from concurrent API requests.
- FST-028 migration V6 adds `applications_enabled` (initially false) and nullable
  `application_consent_at`. Enabling requires a recorded explicit consent;
  delete-all resets both fields. Preference writes share the policy lock.
  JSON exports include `protectionPreferences`; ZIP exports include
  `protection-preferences.csv`. These preferences do not claim current blocking.
- FST-050 migration V10 adds `website_routing_method`, constrained to
  `SYSTEM_PROXY` (the compatibility default) or `BRAVE`. JSON/CSV export includes
  the selection; delete-all resets it. V9 clears the older browser-only website
  consent so the wider system-proxy scope requires fresh acknowledgement.
- Migration V11 clears previous website consent/enabled state and selects
  automatic routing because persistent policies require expanded consent.
  Rules and application-suspension consent are preserved.
- FST-050 migration V7 adds `websites_enabled` (initially false) and nullable
  `website_consent_at`, with a check requiring consent while enabled. This is
  separate from suspension consent and shares the policy lock, export and reset
  lifecycle. Native settings snapshots live in a bounded ownership journal in
  the data directory, not in the domain event log. Recovery compares current
  values and preserves a user's replacement proxy configuration.
- `blocking_rule`: UUID PK, policy FK, display name, target type, nullable
  application platform/match kind, entered target value, non-null canonical
  `target_key`, category, action, enabled flag and UTC created/updated timestamps.
  Use variable-length text for names/values/keys and enforce target variant
  shape. Category is initially `OTHER`.
- `UNIQUE(policy_id, target_key)` enforces typed canonical equality even for
  website targets whose app-only fields are null. Keys encode components
  unambiguously; reuse domain normalization. Do not rely on concatenation with
  ambiguous delimiters or nullable-column uniqueness.
- Lock the policy row before loading rules for a mutation and hold it through
  commit. This serializes creates, edits, deletes and rule reset without stale
  aggregate writes. Domain validation and the database constraint both protect
  duplicates. A failed edit rolls back all changes.
- Deleting the last rule or all personal data retains the singleton policy
  with zero rules. Export includes configured rules, not internal lock/key data.
  Listing order is creation timestamp then rule UUID; precedence remains a
  domain decision independent of display order.

Reconstitute the policy through validated domain constructors. Keep the policy
lock in an application port implemented using the existing transaction manager;
do not introduce Spring lock types into the domain. Flush mutations before
reading response DTOs. Preserve unchanged rule timestamps/IDs and update only
changed/new rows. Translate recognized target-key conflicts to `DUPLICATE_RULE`,
not arbitrary persistence errors. Listing reads committed data without runtime
probes or mutation. Catalog discovery has no persisted table.

### `app_settings` and `timer_profile`

`app_settings` stores one row per installation: the selected default
`timer_profile_id`, daily goal hours, theme, notification preference and data
retention policy. `timer_profile` stores the entity rows owned by the
`AppSettings` aggregate: profile ID, name, work/short-break/long-break seconds,
intervals before a long break, independent auto-start flags, and audit fields.
Profile names are unique without regard to case. The aggregate always retains
at least one profile; deleting the current default requires selecting a
replacement first. Starter profiles are editable and deletable.

At first run, seed Classic (25/5/15 minutes), Deep work (50/10/20 minutes) and
Quick session (15/3/10 minutes), each with four work intervals before a long
break and both auto-start flags disabled. Classic is the initial default. The
initial daily goal is three hours, theme is light, notifications are enabled
and retention is keep forever. New profiles copy the current default's timer
preferences. The active session does not read this row after creation; it uses
its own `settings_snapshot`.

An Overview one-session duration override is not written to `timer_profile` or
`app_settings`. The session's `settings_snapshot` stores the overridden work,
short-break and long-break durations together with the default profile's
interval count and auto-start flags.

## 3. Event delivery and read-model tables

### `domain_event_outbox`

Durable event records are appended in the same database transaction as the
aggregate update. Columns: `event_id` (UUID PK), `event_type`, `aggregate_id`,
`occurred_at` (UTC), `payload` (CLOB/JSON), `delivered_at` (nullable UTC) and
`attempt_count`, `next_attempt_at` (nullable UTC) and `last_error`. FST-015
polls due rows in occurrence order, broadcasts session events after commit,
and marks them delivered once the local WebSocket server accepts the message.
Dispatch failures are retried with exponential delay capped at 60 seconds.
WebSocket delivery is best-effort: clients recover the latest state through
REST after reconnect, and duplicate broadcasts are identified by `event_id`.
Rows are retained with their source session/distraction data for deterministic
projection rebuilds; retention cleanup deletes an event when its source data
expires. Delete-all removes the outbox in the same operation so pending events
cannot recreate deleted data. Future projections will track their own durable
receipts independently of WebSocket delivery.

FST-013 persists outbox records atomically with session writes. The dispatcher
that processes pending records is tracked separately under FST-015.

### `projection_event_receipt` (planned)

This generic receipt table is a future design, not an applied migration. The
implemented distraction worker uses its event ledger as receipts. Each future projection records `(projection_name, event_id)` under a unique
constraint in the same transaction as its read-model update. This makes retries
and explicit replays safe from duplicate increments.

### `daily_progress` (planned)

This streak read model is not created by the current migrations.

One row per calendar day (`progress_date` unique). It stores completed sessions,
focus/break seconds, distraction count, current streak and longest streak. It is
updated by `DailyProgressProjection` from `SessionCompleted` and
`DistractionDetected`.

### `distraction_log`

FST-037 migration V8 creates the `distraction_projection_event` ledger, a
singleton projection lock and the derived `distraction_log`. Ledger event UUIDs
are the projection's deduplication receipts. The log uses detection UUID as PK,
session FK, nanosecond UTC detection time, immutable detection payload and nullable
outcome payload. Session/time indexes support filtered stable pagination. Both
ledger and log reference sessions with `ON DELETE CASCADE`.

Consume only `DistractionDetected`, `DistractionBlocked` and
`DistractionBlockFailed`. Insert the ledger entry, rebuild its detection view and
mark source delivery in one transaction under the projection lock. Outcomes may
arrive first; no log is fabricated until detection exists. Validate correlated
facts and chronology against the domain log contract; incompatible outcomes are
retained as evidence but never reported as confirmed enforcement. Select the
earliest valid outcome by timestamp/event UUID deterministically. A malformed
source transaction rolls back and gets safe bounded retry diagnostics, allowing
other events to proceed without starving session WebSocket delivery.

History/retention/delete-all acquire the projection lock and lock owning session
rows before deleting source events and sessions. Distraction append locks and
checks its session, discarding delayed observations once it has been deleted.
This prevents an in-flight write from resurrecting deleted personal history.
JSON and CSV exports include projected logs. Rule changes cannot alter recorded
snapshots. Native handles, titles, full browsing URLs and traffic are excluded.

`ProductivitySummary` is **not** a table. The MVP analytics endpoint assembles
it per query from completed session and interval data. Distraction history is implemented separately; the analytics summary does not depend on
`DailyProgress` or `DistractionLog`.

## 4. Phase 3 tables

`study_material` and `detected_content` are created only when Content
Intelligence is enabled. `focus_session.study_material_id` is nullable until
then. These tables stay local; captured content is never uploaded.

Screen captures are stored as local files under the application-data directory,
associated with a session. They are opt-in, follow `retention_days`, and are
removed with their session or by delete-all.

## 5. Transactions and consistency

On the first settings read, the local backend serializes initialization and
commits the installation settings and all default timer profiles in a separate
transaction before returning to the caller. Concurrent startup requests then
read the same complete defaults, even when a caller's session transaction has
not committed yet. Initialization survives a later rollback of that caller.
Subsequent settings edits remain in their application-service transaction.

1. The application service opens a transaction.
2. The aggregate is loaded, validated and saved.
3. Domain events are collected by the aggregate and appended to
   `domain_event_outbox` in the same transaction.
4. The transaction commits.
5. An outbox dispatcher retries pending events and delivers them to projections
   and WebSocket after commit. WebSocket delivery remains best-effort.

Projections are **idempotent** and **eventually consistent**. A duplicate event
must not duplicate a log row or double-count a daily total. If a projection
fails, the write-side data remains correct; the outbox retries it. Rebuilds use
retained sessions and outbox events. Once retention deletes source data and its
events, that data can no longer be reconstructed.

## 6. Retention and deletion

- Cleanup runs on startup and daily while the app is open.
- Data older than `retention_days` is deleted, except the active session.
- "Keep forever" disables time-based deletion.
- "Delete all data" requires explicit confirmation, stops the active session,
  removes sessions, intervals, distraction logs, daily progress, outbox events,
  projection receipts, profiles and settings, then recreates default settings
  and starter profiles. FST-048 also clears configured blocking rules while
  retaining one empty policy, under the same transaction/lock discipline.
- "Clear session history" requires explicit confirmation and removes completed
  and abandoned sessions, their intervals and related outbox events. It
  preserves settings and any active session.
- The read models can be rebuilt after deletion only from data that still
  exists; deletion is intentionally irreversible.

## 7. Migrations

- Flyway applies versioned migrations from `db/migration` and records applied
  versions in its schema-history table.
- Schema changes use versioned migrations; never rely on Hibernate
  `ddl-auto=update` in production builds.
- Migration V3 adds `project_name`, backfills pre-existing sessions with
  `Focus session`, then enforces `NOT NULL` without rewriting session history.
- Migrations are forward-only and tested against a database created by the
  previous release.
- A backup is taken before a destructive migration; if the migration fails, the
  app starts in read-only diagnostics mode rather than losing data.

All instants are stored in UTC. `progress_date` is derived with the operating
system's current time zone. If that zone changes, rebuild daily projections from
retained UTC session timestamps and outbox events so historical dates use the
current zone consistently.

## 8. Projection recovery and future rebuilds

The distraction worker retries retained pending outbox events idempotently.
The append-only distraction ledger keeps source facts and can rederive a
correlated detection view as new events arrive. It is not a public rebuild API.
Do not clear its ledger as if it were a disposable receipt table: the ledger
also contains the immutable source evidence. See [distraction_log](#distraction_log)
for locking, chronology and deletion rules. No recovery/replay operation may
repeat native enforcement.

A full maintenance replay runner and daily-progress/streak rebuild remain future
work. Such tooling must operate on retained source data under the relevant locks,
be deterministic, and never recreate history removed by retention or deletion.

## 9. Related documents

- [Domain model](../DM/DomainModel.md)
- [System architecture](../SystemArchitecture/Architecture.md)
- [ADR-005 H2 vs SQLite](../decisions/ADR-005-H2VsSQLite.md)
- [Test strategy](../testing/TestStrategy.md)
