# Test Strategy

The test strategy protects the timer, privacy and read-model guarantees. Tests
are layered: fast domain tests for invariants, application tests with fakes,
integration tests for adapters, and a small E2E suite for desktop flows.

### Interval transaction regression (2026-11-26)

CI exposed a race in IntervalCompletionTransactionTest: increasing a scheduled
task's fixed delay does not delay its first invocation. Give that integration
fixture an explicit initial delay so only the test invokes interval completion.
Session aggregate reads must fetch the parent and intervals in one database
statement, avoiding inconsistent reconstruction if another transaction commits
between parent and lazy-child reads. Verify both ID and active-session loading
use one statement and retain rollback/outbox assertions. Keep domain validation
strict; do not hide inconsistent persisted state by weakening its invariants.

## 1. Test levels

| Level | Scope | Tooling | Runs in CI |
|---|---|---|---|
| Domain unit | Aggregates, entities, value objects, domain services, state transitions | JUnit 5, AssertJ | Yes |
| Application | Use-case orchestration, transactions, event publication, error mapping | JUnit 5, fakes/Mockito | Yes |
| Integration | JPA repositories, projections, REST controllers, WebSocket, security filter | Spring Boot Test, MockMvc, H2 | Yes |
| Architecture | Dependency rule, package boundaries, no infrastructure in domain | ArchUnit | Yes |
| Contract | REST/WebSocket payloads and error codes | Spring REST Docs / JSON assertions | Yes |
| E2E | Start → pause → resume → stop, history, analytics, settings, reconnect | Playwright + Tauri driver | Nightly / release |
| Performance | Latency, memory, seeded history/analytics | JMH / benchmark harness | Nightly |
| Privacy | Runtime stays on loopback; no telemetry dependencies | Source/dependency audit and Linux packaged network guard | Yes |

## 2. Domain tests

- Every aggregate invariant has a positive and a negative test.
- `FocusSession` state transitions are table-driven; invalid transitions return
  `INVALID_SESSION_STATE`.
- Session factories reject inconsistent snapshots and preserve valid interval
  order and state on reconstitution.
- Paused time is excluded from focus duration; break time never counts as focus.
- Stopping at 299 seconds of work abandons a session; stopping at 300 or more completes it.
- Long-break scheduling counts work intervals only, excludes short breaks, and repeats after a long break.
- The settings snapshot is immutable after creation.
- `BlockingPolicy` path/ID/process and most-specific-domain precedence are tested.
- `BlockingDecision` is read-only; no policy mutation during evaluation.
- `AppSettings` validation boundaries (1/180, 1/60, 1/120, 1/12, 7/3650) are
  tested.
- Planned `HourStreak` acceptance: five-minute threshold, today open, gap resets
  current but not longest. This does not claim an implemented streak projection.

## 3. Read-model and projection tests

Distraction projection is implemented. Daily-progress/streak rows below describe
planned acceptance criteria, not passing implementation tests.

| Scenario | Assertion |
|---|---|
| `SessionCompleted` delivered once | `DailyProgress` increments exactly once. |
| Same event delivered twice | No duplicate row and no double count. |
| `DistractionDetected` + `DistractionBlocked` out of order | Log converges to the correct final state. |
| `DistractionBlockFailed` | Entry is marked failed with a reason. |
| Rebuild from persisted sessions | Daily totals and streaks match the incremental projection. |
| Projection failure | Write-side transaction is not rolled back; retry/replay succeeds. |

`ProductivitySummary` is assembled per query; tests assert the assembler is
deterministic and does not mutate `DailyProgress` or `DistractionLog`.

## 4. Integration tests

- JPA adapter tests use an isolated H2 in-memory database and apply the same
  Flyway migrations as the file-backed application database.
- Repository round-trips preserve value objects and interval order.
- Active-session recovery finds exactly one `RUNNING`, `PAUSED` or
  `WAITING_FOR_NEXT_INTERVAL` session after restart and preserves the interval's
  remaining time.
- REST tests cover each endpoint, validation, 401/403/404/409/422/500 mapping.
- WebSocket tests cover connect, event delivery, disconnect and reconnect.
- Desktop notification tests cover one native notification per unique
  `interval.completed` event, distinct work/break messages using the previously
  displayed interval, no notification for `session.completed`, and suppression
  when the preference is off or OS permission is unavailable.
- Settings tests cover the enabled-by-default startup permission check, keeping
  the preference on after a grant, turning it off after denial, and requesting
  permission again after a later user activation.
- Packaged desktop smoke checks exercise notification permission and delivery
  for work and break completion on supported operating systems; browser-only
  tests mock the native notification adapter.
- Retention cleanup deletes old data but never the active session.
- "Delete all data" leaves defaults and no user rows.
- Flyway migrations apply to a copy of the previous schema.

## 5. Privacy and security tests

- `npm run privacy:audit` checks runtime source endpoints and direct/resolved
  frontend and Rust dependencies for non-local endpoints and telemetry or
  crash-reporting SDKs.
- The packaged Linux smoke flow runs with a socket guard that rejects and logs
  non-loopback TCP connects and UDP sends. The smoke flow must complete without
  any logged attempt. Build-time dependency/runtime downloads are excluded;
  this audit covers the installed app's runtime.
- The app rejects requests without the bearer token (`401`) and non-loopback
  origins (`403`).
- Dependency and licence scans fail on high/critical findings or copyleft in
  distributed artefacts.
- Secret scanning fails on committed tokens.
- Schema review confirms no keystrokes, clipboard, browsing history or file
  contents are stored.

## 6. Performance tests

| Scenario | Target |
|---|---|
| Start session p95 | < 200 ms |
| History query for 10k sessions p95 | < 300 ms |
| Analytics for 366 days p95 | < 500 ms |
| Timer drift over 2 hours | ≤ 1 s |
| Backend idle RSS | < 250 MB |
| UI idle RSS | < 150 MB |
| DB size for 5 years | < 50 MB |

Use a fake clock for timer tests; never sleep for real time in unit tests.

## 7. Coverage and quality gates

| Gate | Threshold |
|---|---|
| Domain line coverage | ≥ 85% |
| Overall backend line coverage | ≥ 75% |
| ArchUnit violations | 0 |
| High/critical dependency vulnerabilities | 0 |
| Privacy network test | Pass |
| Contract tests | Pass |
| Build + tests time | < 5 minutes |

Coverage is a floor, not a goal: a change that adds untested branches can still
fail review even if the percentage is above the threshold.

## 8. CI pipeline

```text
1. Format/static analysis
2. Compile + ArchUnit
3. Domain and application unit tests
4. Integration tests (H2, MockMvc, WebSocket)
5. Privacy/network sandbox test
6. Dependency, licence and secret scans
7. Package the desktop bundle
8. Nightly: E2E matrix (Windows, macOS, Linux) + performance
```

The PR checklist requires that changed behaviour updates the matching use case,
relevant design documentation and traceability row.

## 9. Test data

- Use fixed dates and a fake clock; avoid "today" in assertions.
- Use builders for aggregates and value objects; do not share mutable fixtures.
- Seed history/analytics data with deterministic generators.
- Never use real personal data in tests or screenshots.

## 10. Blocking verification

The [domain](../DM/DomainModel.md), [API](../api/RESTAndWebSocket.md),
[persistence](../data/Persistence.md) and [architecture](../SystemArchitecture/Architecture.md#43-distraction-control)
are the current contracts. ADRs record rationale, not test-run diaries.
Run backend verification with a full Java 17-compatible JDK; the bundled JRE
lacks instrumentation tooling required by Mockito. Run frontend tests, build,
lint and privacy audit from `frontend/`.

| Area | Meaningful checks |
| --- | --- |
| Pure domain | Typed target validation; Windows/POSIX normalization; exact package IDs; domain/IDN boundaries; path/ID/process precedence; canonical duplicates; enabled/empty policies; work eligibility; immutable event correlation and chronology. |
| Rules and persistence | Migrations on existing/empty databases; singleton policy and target constraints; stable IDs/timestamps; target replacement; atomic invalid/duplicate batch rollback; concurrent mutations without lost updates; export/reset and history-only preservation. |
| API and transport | Bearer/origin security; strict shapes/error envelopes; PATCH CORS/native dispatch; catalog refresh; filtered stable pagination; separate suspension/routing consent and migrations. |
| Discovery | Bounded malformed/unreadable sources, symlinks, shared launchers, browser shortcuts, Flatpak/Snap metadata, partial providers/cache, package isolation and old snapshot compatibility. |
| Monitoring | All eligible/ineligible states, expiry and races during OS calls, missing processes/identities, unsupported desktop adapters, bounded commands and safe capability diagnostics. |
| Application protection | LOG/WARN/BLOCK, debounce/new instances, PID reuse, external-stop refusal, changes during suspension, read failures, EOF/lease restoration, journal ownership/recovery and unconfirmed Windows increments. |
| Website transport | HTTP authority/framing validation on every request, CONNECT byte transparency, upstream denial before connection, credentials stripped, subdomains/HSTS, existing tunnel reconciliation, pause/read failures and truthful outcomes. |
| Routing and recovery | Stable endpoint ownership and fresh challenges; corrupt/symlink metadata and occupied ports; rapid close/rebind; policy conflicts/independent restoration; preserved Firefox keys; authenticated guardian control; explicit restoration acknowledgement/retry. |
| Log projection | Duplicate and outcome-first delivery; deterministic valid outcomes; immutable facts; malformed-event retry isolation; transactional rollback/delivery marker; no repeated enforcement; exports, retention and delayed writes during deletion. |
| UI | CRUD and atomic picker selection, errors/retries/partial scans, manual fallback, list-row layout, truthful status/history labels, preserved filters/drafts, readiness choices/timeouts/stale responses, focus/Escape and consent before saving. |

### Native test boundaries

Suspend only child processes created by the tests. Browser fixtures use temporary
profiles and controlled HTTP/HTTPS origins; they must not open the learner's
profile or contact public sites to test a blocked domain. Linux policy tests
use private mount/user namespaces, never the user's `/etc` or browser policies.
The namespace resolves executable symlinks before isolation and includes `/bin`
for native Debian launchers; capture bounded startup output on failure.

From `backend/`, optional controlled browser fixtures can be run with:

```bash
FOCUSDESKTOP_FIREFOX=/path/to/firefox ./mvnw -Dtest=BrowserProxyIntegrationTest test
FOCUSDESKTOP_BRAVE=/path/to/brave ./mvnw -Dtest=BraveProxyIntegrationTest test
```

Policy-based Brave cases also require `FOCUSDESKTOP_POLICY_SANDBOX=1` and the
namespace tooling used in CI. See the [workflow](../../.github/workflows/build.yml)
for exact platform configuration. Policy tests must launch/relaunch normally
without proxy flags, reuse a profile, and check an additional profile. Fresh
verification is required after listener replacement. Shutdown DIRECT fallback
must not turn intentional denials into allowed requests.

Windows/macOS `NativePlatformConnectionTest` uses isolated Edge/Chrome profiles
and real temporary registry/network configuration on ephemeral CI runners,
then restores it. Verify quoting through encoded Windows batches, macOS empty
and disabled PAC readback, and normal browser shutdown before relaunch. A
screenshot's completion is not proof of process exit.

Packaged checks run guardian entry-point self-checks with the bundled Java
runtime and verify installed startup without system Java. AppImage tests cover
helper resource staging/cleanup; OS authorization still needs native acceptance.
The macOS installer retry is bounded to three attempts only for the observed
`hdiutil` resource-busy error; unrelated failures stop immediately.

### Evidence and remaining acceptance

Historical passing four-platform installer/smoke matrices include `a9c8d9c`
([run 45767001748](https://github.com/MiguelRibeiro1210/Focus-and-Study-Tracking/actions/runs/45767001748))
and the persistent-connection correction `58a2eb8` (run `45964299778`). These are
point-in-time evidence, not verification of later changes.

Linux isolated native tests have exercised Brave policy routing, normal
relaunch/additional profiles, controlled HTTP/HTTPS denial, focus transitions,
and shutdown recovery. Firefox transport also has a controlled native fixture.
Headless live-policy-refresh IPC in the namespace was not established as
acceptance evidence. Windows/macOS CI probes use Edge/Chrome; they do not prove
Safari, every Firefox version, Flatpak/Snap packaging, or every permission path.
Verify these separately and keep outstanding acceptance on the project board.

The ordinary packaged network guard runs with website consent off. Consented
proxy tests separately permit only request-driven forwarding; adapter mocks do
not establish native coverage or prove all browsing is protected.

### Interval notification sound

Frontend tests verify one native request carrying the appropriate system sound
(Windows Default, macOS Ping, Linux complete), retained sound when icon lookup
fails, no delivery with denied permission/disabled preferences, and the renamed
Settings control. The plugin is already installed; no backend, schema, or
additional audio player is introduced.

For packaged native acceptance, finish a work interval and each break type,
confirm one notification/chime, then disable **Interval notifications** and
confirm neither is requested. Check muted/quiet mode and the local notification
daemon separately; mocked frontend calls do not prove audible hardware playback.

### Windows website-setup responsiveness regression

`WindowsBrowserPoliciesTest` checks that setup inspects both user/machine proxy
conflicts with one bounded process and refuses malformed/occupied snapshots
before writes. Guardian tests use an injected monotonic clock to verify cheap
heartbeats, ownership revalidation at five seconds, user-change preservation,
and EOF/lease restoration without waiting for the registry-check interval.

The Rust loopback fixture deliberately holds a website setup response open,
asserts the request future yields on its first poll, and completes another
API request before releasing setup. It also checks bearer/origin headers,
JSON responses and bodyless responses. Run `cargo test --lib --locked` from
`frontend/src-tauri/`; packaging CI runs it on every platform. These checks
exercise worker dispatch and scripted Windows contracts; a rebuilt Windows
installer still needs the user's native freeze reproduction retested.

## 11. Related documents

- [Functional requirements](../requirements/FunctionalRequirements.md)
- [Non-functional requirements](../requirements/NonFunctionalRequirements.md)
- [Traceability](../requirements/Traceability.md)
- [Packaging checklist](packaging.md)
- [Privacy audit](privacy-audit.md)
