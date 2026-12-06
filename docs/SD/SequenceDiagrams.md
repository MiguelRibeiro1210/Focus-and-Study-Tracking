# Sequence Diagrams

Each sequence diagram shows one use case from the UI or scheduler through the
controller, application service, domain and adapters. Messages are numbered with
PlantUML `autonumber`; most diagrams show the successful scenario. The distraction diagrams also show
eligibility, unsupported capability and enforcement failures so they do not imply
that saving a rule guarantees protection.

## 1. Diagram index

| # | Use case | Source | Render | Main participants |
|---|---|---|---|---|
| 1 | UC-01 Start focus session | [`SD_StartSession.puml`](SD_StartSession.puml) | [`SD_StartSession.svg`](SD_StartSession.svg) | UI, `SessionController`, `StartSessionUseCase`, `FocusSessionRepository`, `AppSettingsRepository`, event publisher |
| 2 | UC-02 Pause session | [`SD_PauseSession.puml`](SD_PauseSession.puml) | [`SD_PauseSession.svg`](SD_PauseSession.svg) | UI, `SessionController`, `PauseSessionUseCase`, `FocusSession` |
| 3 | UC-03 Resume session | [`SD_ResumeSession.puml`](SD_ResumeSession.puml) | [`SD_ResumeSession.svg`](SD_ResumeSession.svg) | UI, `SessionController`, `ResumeSessionUseCase`, `FocusSession` |
| 4 | UC-04 Stop session | [`SD_StopSession.puml`](SD_StopSession.puml) | [`SD_StopSession.svg`](SD_StopSession.svg) | UI, `SessionController`, `StopSessionUseCase`, `DailyProgressProjection` |
| 5 | UC-05 Complete interval | [`SD_CompleteInterval.puml`](SD_CompleteInterval.puml), [`SD_StartNextInterval.puml`](SD_StartNextInterval.puml) | [`SD_CompleteInterval.svg`](SD_CompleteInterval.svg), [`SD_StartNextInterval.svg`](SD_StartNextInterval.svg) | Scheduler or learner, interval use cases, `FocusSession` |
| 6 | UC-06 Skip break | [`SD_SkipBreak.puml`](SD_SkipBreak.puml) | [`SD_SkipBreak.svg`](SD_SkipBreak.svg) | UI, `SessionController`, `SkipBreakUseCase`, `FocusSession` |
| 7 | UC-07 View session history | [`SD_QuerySessionHistory.puml`](SD_QuerySessionHistory.puml) | [`SD_QuerySessionHistory.svg`](SD_QuerySessionHistory.svg) | UI, `HistoryController`, `QuerySessionHistoryUseCase`, `SessionQueryRepository` |
| 8 | UC-08 View daily streak | [`SD_CalculateDailyStreak.puml`](SD_CalculateDailyStreak.puml) | [`SD_CalculateDailyStreak.svg`](SD_CalculateDailyStreak.svg) | UI, `AnalyticsController`, `CalculateDailyStreakUseCase`, `DailyProgressReadRepository` |
| 9 | UC-09 View productivity analytics | [`SD_ViewAnalytics.puml`](SD_ViewAnalytics.puml) | [`SD_ViewAnalytics.svg`](SD_ViewAnalytics.svg) | UI, `AnalyticsController`, analytics use case, `SessionAnalyticsReader`, assembler |
| 10 | UC-10 Configure timer settings | [`SD_ConfigureTimerSettings.puml`](SD_ConfigureTimerSettings.puml) | [`SD_ConfigureTimerSettings.svg`](SD_ConfigureTimerSettings.svg) | UI, `SettingsController`, `UpdateTimerSettingsUseCase`, `AppSettings`, `TimerPreferences` |
| 11 | UC-11 Configure application settings | [`SD_ConfigureApplicationSettings.puml`](SD_ConfigureApplicationSettings.puml) | [`SD_ConfigureApplicationSettings.svg`](SD_ConfigureApplicationSettings.svg) | UI, `SettingsController`, `UpdateApplicationSettingsUseCase`, `AppSettings` |
| 12 | UC-12 Manage blocking rules | [`SD_ManageBlockingRules.puml`](SD_ManageBlockingRules.puml) | [`SD_ManageBlockingRules.svg`](SD_ManageBlockingRules.svg) | UI, `BlockingRuleController`, `ManageBlockingRulesUseCase`, `BlockingPolicy` |
| 13 | UC-13 Detect distracting application | [`SD_ApplicationMonitoring.puml`](SD_ApplicationMonitoring.puml) | [`SD_ApplicationMonitoring.svg`](SD_ApplicationMonitoring.svg) | Dedicated scheduler, session eligibility, `ActiveApplicationPort`, safe capability status |
| 14 | UC-14 Block distracting application | [`SD_ApplicationSuspension.puml`](SD_ApplicationSuspension.puml) | [`SD_ApplicationSuspension.svg`](SD_ApplicationSuspension.svg) | Protection coordinator, native guardian, owned instance, reconciliation and event recorder |
| 15 | UC-15 Review distraction log | [`SD_ReviewDistractionLog.puml`](SD_ReviewDistractionLog.puml) | [`SD_ReviewDistractionLog.svg`](SD_ReviewDistractionLog.svg) | UI, `DistractionController`, query use case, `DistractionLogReadRepository` |
| 16 | UC-13/14 Detect and block website (FST-050) | [`SD_DetectAndBlockWebsite.puml`](SD_DetectAndBlockWebsite.puml) | [`SD_DetectAndBlockWebsite.svg`](SD_DetectAndBlockWebsite.svg) | Consented loopback PAC/proxy, policy, outcomes and owned settings recovery |
| 17 | Automatic routing and owned restoration | [`SD_PersistentBrowserRouting.puml`](SD_PersistentBrowserRouting.puml) | [`SD_PersistentBrowserRouting.svg`](SD_PersistentBrowserRouting.svg) | Settings, authorized guardian, browser policies, stable proxy and recovery journal |
| 18 | Select installed applications | [`SD_SelectApplications.puml`](SD_SelectApplications.puml) | [`SD_SelectApplications.svg`](SD_SelectApplications.svg) | Catalog providers, picker, atomic rule batch |
| 19 | Check blocking before session start | [`SD_StartSessionBlockingSetup.puml`](SD_StartSessionBlockingSetup.puml) | [`SD_StartSessionBlockingSetup.svg`](SD_StartSessionBlockingSetup.svg) | Timer draft, readiness APIs, setup/continue/cancel |

## 2. Conventions

- **Transaction boundary:** the application service owns the transaction and
  writes domain events to a transactional outbox in the same commit. An
  idempotent dispatcher processes them after commit.
- **Read models:** analytics and distraction-log queries go through read-model
  ports. They never load aggregates or run domain rules.
- **Projections:** distraction events feed an idempotent log worker. A failed
  projection is retried without repeating enforcement. Daily-progress/streak
  projection remains planned and is shown only as a future flow.
- **WebSocket:** live updates are best-effort snapshots emitted after committed
  state changes. The client reconciles by reading the authoritative snapshot
  after reconnect and polls the active session every 30 seconds while running.
- **Errors:** error codes (`ACTIVE_SESSION_EXISTS`, `INVALID_SESSION_STATE`,
  `INVALID_DATE_RANGE`, `VALIDATION_ERROR`, etc.) and HTTP status codes are
  defined in [`../api/RESTAndWebSocket.md`](../api/RESTAndWebSocket.md); they are
  outside the happy-path scope of most diagrams. Distraction flows explicitly
  include rejection/capability boundaries.
- **Privacy:** productivity records remain local. The consented website proxy
  may forward only client-requested traffic; see [ADR-011](../decisions/ADR-011-WebsiteProtection.md).

## 3. Read-model flows

### Session completion

`SD_StopSession` records `SessionCompleted` or `SessionAbandoned` in the outbox
in the same transaction as the aggregate save. The session dispatcher publishes
timer snapshots after commit. Any daily-progress participant shown in older
session diagrams represents the planned streak integration.

### Distraction detection and outcomes

`SD_ApplicationMonitoring` shows foreground observation and eligibility checks;
`SD_ApplicationSuspension` shows committed detection, current decision checks,
owned suspension, reconciliation and restoration. `SD_DetectAndBlockWebsite`
shows host-based proxy decisions, while `SD_PersistentBrowserRouting` owns
browser connection, permission and network-setting recovery.

`SD_ReviewDistractionLog` shows the dedicated worker projecting immutable
snapshots after commit. The ledger is append-only; the derived detection view
gains only a validated outcome. Replay never invokes native enforcement.
Distraction events do not feed the session WebSocket or an implemented daily
streak projection. Status/history polling exposes feedback and recorded results.

The [test strategy](../testing/TestStrategy.md#10-blocking-verification) separates
automated fixtures, native evidence and remaining browser/platform acceptance.

### Analytics and streaks

`SD_ViewAnalytics` queries completed sessions and their persisted work/break
intervals and assembles `ProductivitySummary`. Distraction metrics are deferred
until Phase 2 tracking data exists.
`SD_CalculateDailyStreak` describes the planned `DailyProgress`/`HourStreak`
read flow; it is not implemented acceptance evidence. Analytics queries are
read-only and can run while a session is active.

## 4. Related documents

- [Use case catalogue](../UseCases/UseCases.md)
- [System sequence diagrams](../SSD/SystemSequenceDiagrams.md)
- [Domain model](../DM/DomainModel.md)
- [REST and WebSocket API](../api/RESTAndWebSocket.md)
