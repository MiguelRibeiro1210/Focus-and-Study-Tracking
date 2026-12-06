# Domain Model

The domain model describes the business vocabulary of FocusDesktop. It is a
conceptual model: it shows business concepts, their stereotypes and their
relationships, not implementation details such as repositories, frameworks or
database columns.

The source of truth is [`DM.puml`](DM.puml); the rendered view is
[`DM.svg`](DM.svg). This conceptual model records business concepts and their
relationships. Runtime responsibilities and interfaces are described in the
architecture, use case, API, persistence and sequence documentation.

> **Convention:** the [conceptual diagram](DM.puml) uses class names
> plus stereotypes and business concepts only. Multiplicities are deliberately
> provisional and will be reviewed separately from the structural model.

## 1. Bounded contexts

| Context | Type | Aggregate root | Phase | Responsibility |
|---|---|---|---|---|
| **Session Tracking** | Write model | `FocusSession` | MVP | Owns the focus-session lifecycle, work/break intervals and the timer snapshot. |
| **Distraction Control** | Write model | `BlockingPolicy` | Phase 2 | Owns blocking rules, active-window evaluation and block decisions. |
| **Progress & Analytics** | Read model | — | MVP / Phase 2 | Projections for daily progress, productivity summaries and the distraction log. |
| **Preferences** | Write model | `AppSettings` | MVP | Owns timer defaults, theme, notifications and retention policy. |
| **Content Intelligence** | Write model | `StudyMaterial` | Phase 3 | Owns study material and locally recognized content; behind a feature flag. |

`Progress & Analytics` intentionally has **no aggregate root**. Its concepts are
read models built from domain events and persisted sessions. This keeps the
write model small and makes analytics rebuildable.

## 2. Context map

```text
Preferences ──provides defaults for──▶ Session Tracking
Session Tracking ──studies───────────▶ Content Intelligence   (Phase 3)
Distraction Control ──emits──────────▶ Progress & Analytics    (events)
Session Tracking ──────emits──────────▶ Progress & Analytics    (events)
```

Cross-context references are by identifier or by a small value object, never by
a direct object graph. The conceptual relationships are:

- `AppSettings --> FocusSession : provides defaults for`
- `FocusSession --> StudyMaterial : studies`
- `DistractionControl` and `SessionTracking` publish events consumed by
  `ProgressAnalytics`.

## 3. Aggregates

### 3.1 Session Tracking — `FocusSession`

**Aggregate root:** `FocusSession`
**Entities:** `SessionInterval`
**Value objects:** `SessionId`, `IntervalId`, `SessionSettings`, `Duration`,
`TimeStamp`, `ProjectName`, `SessionType`, `SessionState`, `IntervalState`

`FocusSession` is the consistency boundary for the session lifecycle. It owns
the interval collection, required immutable project name, and settings
snapshot used when the session was created. A project name labels one session;
it is not a reusable project catalogue entry. Names are trimmed and contain
1–120 characters.

**Invariants**

- At most one session is `RUNNING`, `PAUSED` or
  `WAITING_FOR_NEXT_INTERVAL` per installation.
- A session can only move through the transitions defined by the state machine
  (`IDLE → RUNNING ⇄ PAUSED`, `RUNNING → WAITING_FOR_NEXT_INTERVAL → RUNNING`,
  with `PAUSED → RUNNING` also allowed when a paused break is skipped, then
  `COMPLETED` or `ABANDONED`).
- A break can be skipped while pending or while paused; skipping records it as
  `SKIPPED`, retains any elapsed break duration, discards the remaining time,
  and starts a new work interval.
- Paused time never counts as focus time.
- A completed or abandoned session is immutable.
- The project name is required, normalized at creation and immutable for the
  full session lifecycle.
- Stopping with less than five minutes of actual work time marks the session
  `ABANDONED`; five minutes or more marks it `COMPLETED`. Break time is excluded.
- The actual focus duration is the sum of completed work intervals, within one
  second.
- The settings snapshot is never rewritten by later preference changes.

`FocusSessionFactory` creates and reconstitutes the aggregate from immutable
snapshots; it validates interval ordering and consistency between session and
interval states. `SessionIntervalFactory` creates and reconstitutes interval
entities. State transitions remain on `FocusSession` and `SessionInterval`.
`SessionIntervalScheduleService` selects the next interval type without
mutating the aggregate. `intervalsBeforeLongBreak` counts completed work
intervals only: for a value of four, the first three completed work intervals
are followed by short breaks and the fourth by a long break. The cycle then
repeats.

**Events:** `SessionStarted`, `SessionPaused`, `SessionResumed`,
`SessionCompleted`, `SessionAbandoned`, `IntervalCompleted`, `IntervalStarted`.

**Repository:** `FocusSessionRepository` (write side only).

### 3.2 Distraction Control — `BlockingPolicy`

**Aggregate root:** `BlockingPolicy`
**Entities:** `BlockingRule`
**Value objects:** `BlockingPolicyId`, `BlockingRuleId`, `ApplicationTarget`,
`WebsiteTarget`, `ObservedDistraction`, `AppIdentifier`, `BlockingDecision`,
`BlockingAction`, `DistractionCategory`

A rule owns a typed target identifying what the learner wants to restrict;
it also contains a display name, category, enabled state and action
(`LOG`, `WARN`, `BLOCK`). Application targets identify an executable path or
process name for a declared OS. FST-051 adds exact, namespaced application IDs
for Windows packaged apps, macOS bundles, Flatpak and Snap; observed identities
remain compatible with older path/process snapshots. Website targets identify a domain and include
its subdomains. Window-title pattern matching is deferred.

`BlockingPolicy` evaluates an adapter-supplied observation and returns a
`BlockingDecision` without OS/browser access or persistence. App matching uses
path before application ID before process name; website matching uses the most specific matching
domain. Duplicate canonical targets within the same policy are rejected.
Only enabled rules participate; empty or missing policies do nothing. The
initial implementation has one active policy.

**Domain service:** `DistractionPolicyService` applies eligibility and policy
matching. Monitoring is allowed only while the session is `RUNNING` and its
interval is `WORK`; a running break does not qualify.

**Events:** `DistractionDetected`, `DistractionBlocked`,
`DistractionBlockFailed`, correlated by detection ID and containing snapshots
of the target/rule facts needed to preserve history after rule edits/deletion.

**Repository:** `BlockingPolicyRepository` (write side only).

`DistractionLog` is a separate read model in `Progress & Analytics`. It records
observations, decisions and outcomes; it never owns configured targets or makes
blocking decisions. Monitoring, suspension, website routing, persistence and
log projection are implemented outside the pure domain. The decision rationale
is in [ADR-006](../decisions/ADR-006-distraction-model.md).

**Normalization and matching**

- Display names are trimmed and required. Executable paths must be absolute for
  their declared OS and normalize lexically without requiring a file on disk.
  Process names are single executable names, not paths or wildcards.
- Windows path/process comparisons ignore case; Linux/macOS comparisons retain
  it. Preserve entered application values for display and use canonical values
  for matching/duplicates; never apply the host OS's path syntax to another OS.
- Application IDs are exact case-preserving literals: `windows:<AUMID>`,
  `macos:<bundle ID>`, `flatpak:<app ID>`, or `snap:<instance.application>`.
  Validate the namespace against the declared platform. Older path/process
  snapshots remain readable without an application ID.
- Websites accept bare DNS domains, not URLs, paths, ports, wildcards or IPs.
  Normalize case, IDN to ASCII and a terminal DNS dot. `youtube.com` matches
  itself and `music.youtube.com`, never `notyoutube.com` or
  `youtube.com.example.org`. Observations must come from request hosts, not titles.
- Application duplicate keys are platform/match-kind/canonical-value; website
  keys are normalized domains. Changing name, action or enabled state does not
  create a distinct target. Path precedes ID, then process name; the longest
  matching website suffix wins. No insertion-order tie is needed.
- App and website evaluations are independent. LOG/WARN site rules do not
  override an application rule blocking the browser itself.
- Transient PID/start-time context authorizes only the observed app instance,
  not every process sharing its name/package. Recheck current eligibility and
  rule state before and after native operations.

Detection/outcome events preserve immutable configured/observed snapshots and
correlation IDs, not raw handles, full URLs or payloads. LOG records detection;
WARN adds feedback; BLOCK requests enforcement and records its actual outcome.
The append-only event ledger and idempotent derived log are specified in
[persistence](../data/Persistence.md#distraction_log).

### 3.3 Preferences — `AppSettings`

**Aggregate root:** `AppSettings`
**Entities:** `TimerProfile`
**Value objects:** `SettingsId`, `TimerProfileId`, `TimerPreferences`,
`DailyFocusGoal`, `NotificationPreference`, `DataRetentionPolicy`, `Theme`

`AppSettings` owns all timer profiles and application preferences. It identifies
exactly one profile as the default. Built-in profiles are starter data only;
they can be edited and deleted like user-created profiles. The application
layer maps the selected profile's `TimerPreferences` to the immutable
`SessionSettings` snapshot owned by `FocusSession`.

**Invariants**

- Work duration: 1–180 minutes.
- Short break: 1–60 minutes.
- Long break: 1–120 minutes and not shorter than the short break.
- Intervals before a long break: 1–12.
- Auto-start work and auto-start breaks are independent profile preferences.
- Profile names are trimmed, non-empty and unique without regard to case.
- At least one profile exists. A profile cannot be deleted while it is the
  default; another profile must first be selected as default.
- A new profile starts as a copy of the current default profile.
- Daily focus goal is an integer number of hours from 1 to 24.
- Retention: 7–3650 days or "keep forever".
- A rejected update leaves the previous settings unchanged.

**Repository:** `AppSettingsRepository`.

**Starter state:** Classic (25/5/15 minutes) is initially selected, with four
completed work intervals before a long break and both auto-start preferences
disabled. Deep work (50/10/20) and Quick session (15/3/10) are also seeded.
The initial daily goal is three hours, theme is light, notifications are
enabled and retention is keep forever. All three starter profiles may later be
edited or deleted subject to the aggregate invariants.

**Overview timer override:** A learner may change any subset of the work,
short-break and long-break durations before starting a session. Unchanged
durations, interval count and auto-start preferences come from the default
profile. The override is not persisted to `AppSettings`; the resulting values
are copied to that session's `SessionSettings` snapshot.

### 3.4 Content Intelligence — `StudyMaterial` (Phase 3)

**Aggregate root:** `StudyMaterial`
**Entities:** `DetectedContent`
**Value objects:** `StudyMaterialId`, `DetectedContentId`, `ContentCategory`

`StudyMaterial` groups locally recognized study content. `FocusSession` may
reference a `StudyMaterial` when the learner links a session to study material,
but the material has its own consistency boundary.

**Phase 3 only:** the context is behind a feature flag and is not part of the
MVP or Phase 2 acceptance criteria.

## 4. Progress & Analytics read models

These concepts are **read models**, not aggregates. `DistractionLog` is updated
by an idempotent projection; `DailyProgress` remains a planned streak read model.
`ProductivitySummary` is assembled on demand from retained persisted session and interval data.

| Read model | Identity | Composed of | Built from |
|---|---|---|---|
| `ProductivitySummary` | `ProductivitySummaryId` | `DateRange`, `FocusScore` | Completed `FocusSession` aggregates |
| `DailyProgress` | `DailyProgressId` | `DistractionLog`, `HourStreak` | `SessionCompleted`, `DistractionDetected` |
| `DistractionLog` | `DistractionLogId` | `ObservedDistraction`, `BlockingDecision` | `DistractionDetected`, `DistractionBlocked`, `DistractionBlockFailed` |

`ProductivitySummary` is assembled per query from completed `FocusSession`
aggregates. Work and break values are derived from intervals owned by each
aggregate; analytics has no direct association to `SessionInterval`. Its focus
score compares recorded work time with planned work time. `DistractionLog` is
persisted separately; `DailyProgress` and streak integration remain planned.
Distraction metrics are not part of the analytics response.

**Read-model rules**

- Projections are idempotent: replaying an event must not duplicate rows or
  double-count values.
- Distraction source events are append-only; the derived log gains a validated
  outcome as delivery completes. Both expire with their owning sessions.
- `DailyProgress` is one row per calendar day.
- A day counts toward `HourStreak` when it has at least one completed work
  interval of 5 minutes or more.
- Deleting read-model data never deletes the write-side session history; the
  projections can be rebuilt from retained source data and outbox events.
- Each projection stores an event receipt with its update so retries and replay
  do not double-count. Events expire with their source data under retention.

## 5. Domain events

| Event | Published by | Consumed by | Purpose |
|---|---|---|---|
| `SessionStarted` | `FocusSession` | WebSocket, diagnostics | Timer screen update |
| `SessionPaused` / `SessionResumed` | `FocusSession` | WebSocket | Timer screen update |
| `SessionCompleted` | `FocusSession` | WebSocket; planned daily-progress projection | Session history and future daily progress |
| `SessionAbandoned` | `FocusSession` | History, diagnostics | Exclude from streaks; carries `BELOW_MINIMUM_FOCUS_TIME` when stopped below the five-minute minimum |
| `IntervalCompleted` | `FocusSession` | WebSocket | Work/break transition with state and remaining-time snapshot |
| `IntervalStarted` | `FocusSession` | WebSocket | Manually started pending interval with remaining-time snapshot |
| `DistractionDetected` | `DistractionControl` | Distraction log projection | Durable detection entry |
| `DistractionBlocked` | `DistractionControl` | Distraction log projection | Mark the log entry as blocked |
| `DistractionBlockFailed` | `DistractionControl` | Distraction log projection | Record the failure reason |

Events are written to the transactional outbox in the same commit as the
aggregate update. A dispatcher processes them after commit; consumers must
tolerate duplicate delivery. WebSocket delivery is best-effort, and the client
reconciles state using REST snapshots.

## 6. Relationship rules

1. **One aggregate root per aggregate.** `BlockingRule` and `SessionInterval`
   are entities inside their roots; `DetectedContent` is inside
   `StudyMaterial`.
2. **Cross-aggregate links are root-to-root.** The model contains
   `AppSettings → FocusSession` and `FocusSession → StudyMaterial`; it does not
   link a value object from one aggregate directly to another aggregate's root.
3. **Read models depend on write models, never the reverse.** `DailyProgress`
   aggregates `FocusSession` data through events; `ProductivitySummary` depends
   on completed `FocusSession` aggregate roots and derives interval values
   through the root.
4. **Value objects are immutable.** A change produces a new value object and,
   where relevant, a new aggregate version.
5. **`DistractionLog` is a read model.** It records `ObservedDistraction` and
   `BlockingDecision`, but it is not the aggregate that produces the decision.

## 7. Related documents

- [Domain model diagram](DM.svg)
- [Use case catalogue](../UseCases/UseCases.md)
- [System architecture](../SystemArchitecture/Architecture.md)
- [Sequence diagrams](../SD/SequenceDiagrams.md)
- [Persistence model](../data/Persistence.md)
- [Glossary](../glossary.md)
