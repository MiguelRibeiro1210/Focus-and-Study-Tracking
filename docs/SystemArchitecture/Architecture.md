# System Architecture

FocusDesktop is a local-first desktop application. A small React/Tauri client
runs on the learner's workstation and talks to a local Spring Boot process over
loopback. The backend owns the timer, session lifecycle, blocking policy and
read-model projections; no productivity data leaves the machine.

![System architecture](SystemArchitecture.svg)

The PlantUML source is [`SystemArchitecture.puml`](SystemArchitecture.puml).

## 1. Architectural goals

| Goal | Consequence |
|---|---|
| Local-first privacy | No cloud dependency, no telemetry, no autonomous outbound calls; only consented request-driven website forwarding. |
| Correct timer behaviour | The backend is authoritative; the UI never computes elapsed time. |
| Recover after restart | An active session is reloaded from the database with its remaining time. |
| Rebuildable progress | Daily progress projections are event-fed; analytics summaries are read from persisted sessions and intervals. |
| Replaceable desktop shell | The UI talks to the local HTTP/WebSocket API, not to Java internals. |
| Testable domain | The domain layer has no Spring or JPA dependency. |

## 2. Containers and responsibilities

| Container | Technology | Responsibility |
|---|---|---|
| Desktop client | React + TypeScript, hosted by Tauri | Timer, history, analytics, settings and distraction-review screens. |
| Local backend | Spring Boot (Java) | REST API, WebSocket updates, use cases, domain model and persistence. |
| Local database | H2 for the MVP; SQLite is a later option | Sessions, intervals, settings, blocking policies and projections. |
| Operating-system adapter | Native Tauri/Java hooks | Active-window detection, process blocking and Phase 3 screen capture. |

The client and backend run as one desktop installation. The backend binds to
`127.0.0.1` and requires a per-installation token. The token is generated at
startup and handed to the client through the Tauri shell.

## 3. Layering

The backend follows the dependency rule:

```text
Infrastructure → Application → Domain
```

- **Domain** contains aggregates, entities, value objects, domain services and
  domain events. It has no Spring, JPA or HTTP types.
- **Application** contains use cases, commands/queries, DTOs and outbound ports.
  It orchestrates transactions and appends domain events to the outbox in the
  same transaction.
- **Infrastructure** contains REST controllers, WebSocket handlers, JPA
  adapters, OS adapters, the clock, the outbox dispatcher and projections.
- **Read models** are projections in `Progress & Analytics`. They are not
  domain aggregates and are never loaded by write-side use cases.

The domain concepts are described in the [domain model](../DM/DomainModel.md);
runtime interactions and persistence are described in the sequence diagrams and
[persistence documentation](../data/Persistence.md).

## 4. Runtime flows

### 4.1 Session lifecycle

1. The UI sends `POST /api/v1/sessions`.
2. `StartSessionUseCase` loads `AppSettings`, resolves the selected default
   `TimerProfile`, applies any one-session duration overrides from Overview,
   maps the effective preferences to a `SessionSettings` snapshot, creates
   `FocusSession` through `FocusSessionFactory` and saves it.
3. The session and `SessionStarted` outbox record commit atomically; the
   dispatcher forwards the event to projections and WebSocket after commit.
4. The backend scheduler invokes interval completion internally. The
   `SessionIntervalScheduleService` selects the next interval type; the
   aggregate applies the transition. The client explicitly starts a pending
   interval through REST when auto-start is disabled. Other changes follow the
   command → aggregate → outbox → projection/WebSocket path.

The timer is server-authoritative. The client renders the remaining time from
the latest snapshot and counts locally between snapshots. It polls the active
session every 30 seconds while running and reconciles immediately after a
state-changing response/event or WebSocket reconnection. WebSocket snapshots
are emitted on state and interval changes, not once per second.

### 4.2 Analytics query

```text
AnalyticsController ─▶ GetAnalyticsSummaryUseCase
    ─▶ FocusSessionRepository ─▶ completed FocusSession aggregates
```

The MVP analytics endpoint reads completed `FocusSession` aggregates and derives
work and break values from their owned intervals. `GetAnalyticsSummaryUseCase`
assembles the response per query without mutating domain state or depending on
a distraction source. The distraction log is persisted separately; daily-progress
and streak integration remain planned.

### 4.3 Distraction control

The Tauri launcher enables `--focusdesktop.blocking.monitor-enabled=true`.
Standalone backend launches leave monitoring off unless explicitly enabled.
Only running, unexpired WORK intervals qualify; pauses, breaks, waiting,
terminal sessions, revoked consent, and failed state reads release restrictions.

The monitor supplies transient application identity; the website proxy supplies
an actual request host. Pure `DistractionPolicyService` evaluates committed
rules. LOG records detection, WARN also publishes local feedback, and BLOCK
requests native suspension or request denial. Commit detection before acting,
recheck eligibility, and record a correlated confirmed/failed outcome afterward.
Database commits and native operations are not one atomic transaction.

A dedicated distraction worker projects durable snapshots into the log without
repeating enforcement or delaying session WebSocket delivery. The analytics
daily buckets count confirmed blocks from this log by detection local date,
including active and abandoned sessions. Overview displays today's
count and refreshes every 15 seconds and on window focus. Daily-progress/streak
projection remains separate. See [persistence](../data/Persistence.md#distraction_log).

### 4.4 Application monitoring and recovery

A dedicated scheduler checks foreground identity every two seconds during
eligible work, then rechecks the same session and interval after the OS call.
No title scraping, screen capture, broad process scan, or command-line capture
is used for matching. Capability failures return safe diagnostics, not invented
identities. Fixed command arrays have bounded time/output and never interpolate
rule text into shell expressions.

| Platform | Foreground adapter | Identity and limits |
| --- | --- | --- |
| Windows | Fixed PowerShell/user32 calls | Foreground PID and process metadata; hosted UWP windows resolve to the actual app PID rather than ApplicationFrameHost. |
| macOS | JXA/AppKit via `osascript` | Frontmost PID and NSRunningApplication bundle identity; a graphical session and permitted metadata access are required. |
| Linux X11 | `xprop` | `_NET_ACTIVE_WINDOW` and `_NET_WM_PID`; needs an EWMH-compatible window manager. |
| Hyprland | `hyprctl -j activewindow` | Foreground PID through compositor IPC. |
| Sway | `swaymsg -t get_tree -r` | Focused leaf PID through compositor IPC. |
| Other Wayland | Unavailable | No generic foreground-PID API or silent XWayland fallback is assumed. |

ProcessHandle resolves the selected process's path/start instant. Package
identity comes from Windows AUMID, macOS bundle metadata, Flatpak process-root
metadata, or Snap confinement metadata. Missing identity never establishes a
package match. PID/start-time checks remain required even for package rules.

An independent native guardian retains owned suspension state, receives fixed
commands over inherited stdin/stdout, and restores on release, EOF, lease expiry,
or startup recovery. Unix uses SIGSTOP/SIGCONT; Windows tracks owned thread
increments through a fixed PowerShell/C# helper. A separate 500 ms coordinator
rechecks current decisions and releases stale restrictions. Known races and
manual recovery limits are recorded in [ADR-010](../decisions/ADR-010-ApplicationSuspension.md).
Packaged Unix helpers use the bundled Java runtime and Spring Boot
PropertiesLauncher; Windows uses system PowerShell.

### Windows setup responsiveness

Local API waits run on a dedicated Tauri blocking worker, never on the UI or
async executor thread. Windows setup reads system PAC/manual-proxy state and
all user/machine browser policy conflicts in one bounded PowerShell process.
Guardian heartbeats retain the 15-second recovery lease independently of native
ownership checks. Windows revalidates registry ownership at most once per five
seconds using a monotonic clock; detecting a user's settings change can take
that interval plus native-query time. Apply and restoration still perform fresh
readback; disabling or EOF does not wait for the ownership-check interval.

### 4.5 Website routing and restoration

The proxy validates HTTP authority/framing and HTTPS CONNECT authorities with
bounded headers, connections, timeouts, and memory. It is not a LAN proxy or a
second API server. Match actual hosts, keep TLS bytes unchanged, strip proxy
credentials from upstream traffic, and retain no full URL or payload. Validate
every persistent HTTP request, not just the connection's first authority.
Reconcile open tunnels when session/rule state changes so an earlier allowed
tunnel cannot bypass a new BLOCK decision. Read failures fail open.

Automatic connection retains a stable installation-owned port/PAC identifier
and a fresh proof challenge per listener. Metadata is bounded and atomically
published under exclusive ownership; corrupt metadata or an occupied saved port
reports unavailable instead of silently choosing another connection. Metadata
retention is not consent or proof. Proxy shutdown waits for its accept thread
before releasing endpoint ownership.

| Platform | Automatic routing | Authorization and scope |
| --- | --- | --- |
| Windows | Per-user Brave/Chrome/Chromium/Edge/Firefox policies and user PAC | Preserve machine/enterprise conflicts; user-owned guardian/journal. |
| Linux | Owned proxy policies for native desktop browsers | PolicyKit (`pkexec`) and an authentication agent; can affect all users/profiles. Flatpak/Snap deployment needs separate setup. |
| macOS | PAC on active network services | Administrator-authorized guardian; Safari and browsers honoring system settings, subject to per-browser verification. |

Policies remain while protection is enabled. For supported existing Chromium
instances, verify support before sending the local `--refresh-platform-policy`
switch; retain only a validated absolute user-data-directory argument. Never
replay browsing URLs or proxy flags from process arguments. Unsupported versions
can reload policies manually; Firefox can need one initial restart. Do not launch
or close browsers for automatic setup.

Elevated Linux/macOS guardians authenticate over a temporary loopback control
socket with a fresh secret read from a private parent-owned file, deleted after
handshake. The channel carries neither API tokens nor browsing traffic. Fixed
administrator-owned journal locations and validated PAC values prevent arbitrary
privileged writes. Stage AppImage Java/JAR resources outside FUSE when needed
and remove staged copies after helper exit. Windows uses per-user helpers.

Snapshot originals before writes. Recover stale journals before applying settings;
restore each still-owned policy independently and preserve concurrent user edits.
Merge Firefox proxy keys without replacing unrelated policies. Require readback
and `RESTORED` acknowledgement; otherwise leave forwarding off and recovery
pending. Denied permission is retried only after explicit user action. Windows
registry batches use validated UTF-16LE encoded PowerShell; macOS restores both
its normalized empty-PAC representation and saved enabled flag.

Legacy BRAVE routing keeps its API contract for existing clients: explicit setup
waits up to 60 seconds for voluntary browser exit, then launches native Brave with
fixed PAC/verification arguments and the existing profile. Cancellation, timeout,
or route changes cancel setup; a verified connection is a no-op. Reusing the
endpoint can check an already-running Brave once, but never cold-launches it
automatically. Normal browser relaunches can lose legacy flags; Automatic
connection is the current UI path. Any tested PAC DIRECT shutdown fallback must
not bypass an intentional block.

### 4.6 Installed-application discovery

Discovery reads Start-menu/App Paths/current-user Store/MSIX metadata on Windows,
application bundles on macOS, and XDG desktop entries/Flatpak/Snap metadata on
Linux. It never executes launchers, installs software, searches the whole disk,
requests administrator access, or contacts an external service. Bound scan
size/depth/count and command time; preserve healthy providers on partial failure.
Resolve native symlinks and reject ambiguous shared launchers/interpreters,
including browser web-app shortcuts that would target the entire browser.

The catalog is an authenticated, 60-second in-memory cache; Refresh rescans.
It has no database table. Unresolved entries show a reason and remain manual.
Discovery does not establish detection or enforcement permission. Namespaced
identity semantics live in the [domain model](../DM/DomainModel.md#32-distraction-control--blockingpolicy),
wire contracts in the [API](../api/RESTAndWebSocket.md#installed-application-catalog-and-batch-add),
and the picker flow in [use cases](../UseCases/UseCases.md#15-uc-12--manage-blocking-rules-phase-2).

## 5. API and event transport

- REST is the command/query transport (`/api/v1/...`).
- WebSocket carries session/interval updates; distraction feedback uses status
  and history APIs, not session WebSocket events.
- The API contract, error codes and event payloads are documented in
  [`../api/RESTAndWebSocket.md`](../api/RESTAndWebSocket.md).
- History CSV export is assembled in the client from the selected history
  pages. In the desktop shell, the Rust Tauri command opens the native save
  dialog and writes the file at the learner-selected path; cancelling leaves
  no file. Browser preview uses the browser download mechanism.

## 6. Persistence and projections

The write model and read model share one local database but use separate tables.
The write side includes `focus_session`, `session_interval`, `blocking_policy`,
`blocking_rule`, `app_settings`, `timer_profile` and the durable outbox.
`distraction_log` is the implemented distraction read model; `daily_progress`
remains planned for streaks. `ProductivitySummary` is computed on read and is
not stored as a table. See
[`../data/Persistence.md`](../data/Persistence.md).

## 7. Security and privacy

- Loopback binding only; non-loopback origins are rejected.
- Per-installation bearer token for every API request.
- No analytics SDK, telemetry or crash uploader. The consented proxy exception
  is defined in [ADR-011](../decisions/ADR-011-WebsiteProtection.md).
- The privacy audit checks runtime endpoints and telemetry dependencies; the
  packaged Linux smoke test rejects and records non-loopback socket traffic.
- Retention cleanup runs on startup and daily; it never deletes the active
  session.
- "Delete all data" requires explicit confirmation and recreates defaults.

## 8. Failure and recovery

| Failure | Behaviour |
|---|---|
| Backend crashes during a session | On restart, the active session is reloaded from the database with its remaining time. |
| WebSocket disconnects | The client reconnects and requests the current timer snapshot. |
| OS denies active-window access | Monitoring is disabled for the session with a capability warning; the timer keeps working. |
| Blocking adapter fails | `DistractionBlockFailed` is published; the learner is warned; the backend stays healthy. |
| Projection misses an event | Retry the durable outbox record or rebuild the projection from retained sessions and outbox events. |

## 9. Deployment

The MVP ships as a Tauri desktop bundle with a bundled JRE and the Spring Boot
application. The backend starts with the desktop shell and uses an embedded H2
database in the user's application-data directory. A CI matrix builds on
Windows, macOS and Linux; installer smoke tests verify the bundle starts
offline.

## 10. Related documents

- [Requirements](../requirements/FunctionalRequirements.md)
- [Domain model](../DM/DomainModel.md)
- [Sequence diagrams](../SD/SequenceDiagrams.md)
- [Persistence](../data/Persistence.md)
- [ADR-001 Local-first](../decisions/ADR-001-LocalFirst.md)
- [ADR-002 Spring Boot sidecar](../decisions/ADR-002-SpringBootSidecar.md)
- [ADR-003 Tauri vs Electron](../decisions/ADR-003-TauriVsElectron.md)
- [ADR-004 DDD layering](../decisions/ADR-004-DDD-Layering.md)
- [ADR-005 H2 vs SQLite](../decisions/ADR-005-H2VsSQLite.md)

## Platform references

- [Windows foreground window](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getforegroundwindow) and [process AUMID](https://learn.microsoft.com/en-us/windows/win32/api/appmodel/nf-appmodel-getapplicationusermodelid)
- [macOS running application metadata](https://developer.apple.com/documentation/appkit/nsrunningapplication)
- [EWMH window properties](https://specifications.freedesktop.org/wm-spec/latest/ar01s03.html)
- [Hyprland IPC](https://wiki.hypr.land/configuring/core/advanced-configuration/using-hyprctl/) and [Sway IPC](https://github.com/swaywm/sway/blob/master/sway/sway-ipc.7.scd)
- [Flatpak metadata](https://docs.flatpak.org/en/latest/flatpak-command-reference.html) and [desktop entry execution syntax](https://specifications.freedesktop.org/desktop-entry-spec/latest/exec-variables.html)
- [Firefox Linux policy locations](https://support.mozilla.org/en-US/kb/customizing-firefox-using-policiesjson) and [Chromium policy refresh switch](https://github.com/chromium/chromium/blob/main/chrome/common/chrome_switches.h)
