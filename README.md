# FocusDesktop

FocusDesktop is an open-source desktop app for focused work and study. Plan work and break intervals, restrict distracting apps and websites, and review your progress with data stored on your own computer.

[Download builds](https://github.com/MiguelRibeiro1210/Focus-and-Study-Tracking/releases) · [Design in Figma](https://www.figma.com/design/85wWEJcb1dyJLyDbH7YpTT/Focus_Desktop?node-id=3-228) · [Documentation](docs/README.md)

![FocusDesktop desktop application preview](FocusDesktop_PromotionalPic.jpeg)

![Java](https://img.shields.io/badge/Java-17-ED8B00?style=for-the-badge)
![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.3-6DB33F?style=for-the-badge&logo=springboot&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?style=for-the-badge&logo=tauri&logoColor=black)
![H2](https://img.shields.io/badge/H2-Local_database-09476B?style=for-the-badge)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-475569?style=for-the-badge)

## Contents

- [Features](#features)
- [Roadmap](#roadmap)
- [Tech stack and architecture](#tech-stack-and-architecture)
- [Project structure](#project-structure)
- [Setup](#setup)
- [Blocking setup](#blocking-setup)
- [Local API and database](#local-api-and-database)
- [Tests and CI](#tests-and-ci)
- [Privacy and security](#privacy-and-security)
- [Known limitations](#known-limitations)
- [Documentation and contributing](#documentation-and-contributing)
- [License](#license)

## Features

- **Focus timer.** Start a named session, pause, resume, or stop it, and alternate between work, short breaks, and long breaks. The backend owns the timer state and sends updates to the interface over WebSocket.
- **Saved timer profiles.** Configure interval lengths, long-break frequency, automatic interval starts, and a default profile. Set a daily focus goal and choose a light, dark, or system theme.
- **History and analytics.** Review completed and abandoned sessions, filter by date and status, and inspect focus totals, completed-session counts, daily activity, and your best day. The Overview compares today's focus time with yesterday, shows progress toward your daily goal, and counts today's confirmed application and website blocks.
- **Distraction rules.** Add, edit, search, enable, or delete website and application rules. Choose Log, Warn, or Block. Website rules include subdomains; application rules support executable paths, process names, and recognized installed-app identities.
- **Installed-app picker.** Search recognized applications, select several at once, and add their rules together. Refresh the catalog after installing apps, or enter an executable or process manually when discovery cannot resolve a launcher.
- **Session-bound protection.** With your permission, FocusDesktop temporarily suspends matching applications and blocks matching website requests during running work intervals. Pauses, breaks, and session completion release active restrictions. Saving a rule alone does not enable protection.
- **Distraction history.** Review recorded detections, warnings, and enforcement outcomes without treating an attempted block as a successful one.
- **Local data controls.** Export data as JSON or a ZIP of CSV files, configure history retention, clean expired history, or delete data through explicit confirmation.
- **Desktop notifications.** Receive interval-completion notifications with a short system sound when OS permission, sound settings, and notification support allow them.

## Roadmap

Development follows the phases in the [product vision](docs/requirements/Vision.md#7-scope-by-phase). These describe the intended scope; a phase can still have unfinished work while later capabilities are already available.

### MVP (Phase 1): Focus and study tracking

The MVP establishes the local desktop experience:

- Start, pause, resume, and stop focus sessions, with automatic work, short-break, and long-break transitions.
- Configure timer durations and automatic starts, and review session history with date filters and pagination.
- Track focus and break time, completed sessions, average session duration, focus score, and daily activity.
- Persist data locally, recover an active session after restart, and package the interface with Tauri and a protected local API.

These foundations are implemented. Daily streak calculation, including current and longest streaks, remains planned within the MVP scope.

### Phase 2: Distraction protection

Phase 2 adds application and website rules, detection during running work intervals, Block/Warn/Log actions, and distraction history. Application protection and website blocking through the consented local proxy are implemented, with native adapters for Windows, macOS, and Linux.

Remaining work includes distraction-category analytics and completing browser and permission acceptance checks across supported platforms. A dedicated session-detail view is also planned.

### Phase 3: Content intelligence (planned)

- Optional local screen capture during sessions.
- Content recognition to identify study material.
- Automatic session categorization.

JSON/CSV export and history-retention controls were originally planned for this phase and are already available. Reusable blocking profiles, system-tray operation, and customizable global shortcuts remain future work without a fixed phase assignment.

## Tech stack and architecture

| Layer | Technologies and responsibilities |
| --- | --- |
| Interface | React, TypeScript, and Vite provide the timer, History, Distractions, and Settings screens. |
| Desktop shell | Tauri 2 and Rust manage the native window, backend startup and shutdown, native transport, notifications, and packaged resources. |
| Backend | Java 17 and Spring Boot manage session lifecycles, blocking rules, analytics, and platform adapters. REST handles commands and queries; WebSocket delivers live session updates. |
| Storage | Embedded H2 stores application data locally. Flyway manages schema migrations; JPA and JDBC adapters handle persistence. |
| Verification | JUnit 5, Spring Boot Test, Vitest, Testing Library, native integration tests, privacy checks, and GitHub Actions cover application and packaging behavior. |

The Tauri shell launches Spring Boot as a local sidecar and waits for it to become ready. The API binds to loopback, and the backend remains the source of truth when the interface reloads.

The Java backend follows Domain-Driven Design with separate domain, application, and infrastructure layers. Domain rules stay independent of Spring, persistence, and operating-system APIs. Application use cases coordinate behavior; infrastructure adapters implement storage, HTTP, WebSocket, and native integration. `FocusSession` owns the session lifecycle, `BlockingPolicy` owns configured rules, and `DistractionLog` is a separate read model.

See the [architecture](docs/SystemArchitecture/Architecture.md), [domain model](docs/DM/DomainModel.md), and [architecture decisions](docs/decisions).

## Project structure

```text
Focus-and-Study-Tracking/
├── backend/
│   ├── src/main/java/com/focusdesktop/
│   │   ├── domain/           # Business rules and domain contracts
│   │   ├── application/      # Use cases and application ports
│   │   └── infrastructure/   # Persistence, API, OS and browser adapters
│   ├── src/main/resources/db/migration/
│   ├── src/test/             # Backend tests
│   ├── mvnw / mvnw.cmd       # Maven Wrapper
│   └── pom.xml
├── frontend/
│   ├── src/                  # React interface and API clients
│   ├── tests/                # Frontend tests
│   ├── src-tauri/            # Rust desktop shell and bundle configuration
│   ├── scripts/              # Runtime staging, smoke and privacy checks
│   └── package.json
├── docs/                     # Requirements, models, diagrams and test guides
└── .github/workflows/        # Verification, installers and releases
```

## Setup

### Install a desktop build

Use a matching installer from [GitHub Releases](https://github.com/MiguelRibeiro1210/Focus-and-Study-Tracking/releases), when published, or download a package artifact from the [build workflow](https://github.com/MiguelRibeiro1210/Focus-and-Study-Tracking/actions/workflows/build.yml).

| Platform | Package |
| --- | --- |
| Windows x64 | NSIS `.exe` installer |
| macOS Intel and Apple Silicon | Separate x64 and ARM64 `.dmg` images |
| Linux x64 | `.deb` and `.AppImage`, targeting an Ubuntu 22.04-compatible baseline |

Release packages include a verified Eclipse Temurin Java 17 runtime, so users do not need a separate Java installation. Windows may download WebView2 during installation if it is missing. macOS builds require macOS 12 or newer and use ad-hoc signing without notarization; first launch may require **System Settings → Privacy & Security → Open Anyway**. Other local packages are unsigned.

### Develop locally

Required tools:

- JDK 17 or a compatible newer JDK.
- Node.js `^20.19.0` or `>=22.12.0`, with npm.
- Rust stable for the desktop shell.
- On Debian/Ubuntu: `libwebkit2gtk-4.1-dev`, `build-essential`, `curl`, `wget`, `file`, `libxdo-dev`, `libssl-dev`, `librsvg2-dev`, and `libayatana-appindicator3-dev`.

```bash
git clone https://github.com/MiguelRibeiro1210/Focus-and-Study-Tracking.git
cd Focus-and-Study-Tracking/backend
./mvnw package -DskipTests
cd ../frontend
npm ci
npm run tauri:dev
```

On Windows, use `mvnw.cmd` with the same goals. The Maven Wrapper downloads the pinned Maven distribution on first use; no global Maven installation is required. Initial setup and uncached dependencies require internet access.

Tauri starts Vite, opens the native window, and manages the backend sidecar. For browser development, run the backend separately from `backend/`:

```bash
./mvnw spring-boot:run
```

Then run `npm run dev` from `frontend/` and open `http://127.0.0.1:5173`. Vite proxies API and WebSocket traffic to `127.0.0.1:8080`. To exercise blocking in browser development, replace the ordinary backend launch with:

```bash
./mvnw spring-boot:run -Dspring-boot.run.arguments=--focusdesktop.blocking.monitor-enabled=true
```

### Build an installer

From `frontend/`:

```bash
npm run tauri:build
```

This packages the backend JAR and a pinned Java runtime whose SHA-256 is verified before staging. Installers appear under `frontend/src-tauri/target/release/bundle/`. Build on the target operating system and architecture; cross-compilation is not configured.

See the [frontend build guide](frontend/README.md#release-packages) and [packaging checklist](docs/testing/packaging.md). The release workflow publishes installers after verification and all packaging jobs pass for a pushed version tag such as `v0.1.0`. Non-release package artifacts are retained for 14 days.

## Blocking setup

1. Open **Distractions → Add distraction**. Add a website domain or choose **Application** to select installed apps. Manual application entry remains available.
2. Open **Settings → Blocking**. Enable **Block apps** or **Block websites**, and accept the relevant suspension or network-routing permission.
3. For websites, use **Automatic connection**, choose **Connect browser**, and open the connection-check address in each browser you use. One successful check does not verify every browser or profile.
4. Start a work interval with an enabled Block rule. The session-start check offers **Set up blocking**, **Start without blocking**, or **Cancel** when setup is missing. Returning from Settings preserves the draft and never starts a session automatically.

Linux, including Hyprland, uses native browser policies and requires PolicyKit (`pkexec`) with an authentication agent. macOS requests administrator permission to change network proxy settings. Windows uses user browser policies and system proxy settings.

The connection is reused across sessions, pauses, rule edits, and normal browser relaunches while website protection and the backend are running. Supported Chromium browsers receive a local policy refresh without closing windows; if needed, reload policies once on the browser's policy page. Firefox may need an initial restart. Flatpak/Snap browsers and custom proxy overrides need separate setup. After upgrading from launch-only browser routing, enabling website protection requires fresh consent.

Turning website protection off or exiting FocusDesktop restores owned settings and stops forwarding. Permission denial, conflicting proxies, and restoration failures are reported in Settings. Use **Retry restoration** when cleanup cannot be confirmed. For a practical check, enable a Block rule for `youtube.com` during a running work interval; previously cached pages may remain visible.

## Local API and database

The API is intended for the local desktop client and development tools. It uses a per-installation bearer token rather than user accounts. The [REST and WebSocket reference](docs/api/RESTAndWebSocket.md) documents endpoint contracts, errors, and live messages.

| Area | Main routes |
| --- | --- |
| Sessions | `/api/v1/sessions`, `/api/v1/sessions/active`, and session lifecycle actions |
| Analytics | `/api/v1/analytics/summary` |
| Rules and discovery | `/api/v1/blocking-rules`, `/api/v1/blocking-rules/batch`, `/api/v1/applications` |
| Protection | `/api/v1/blocking-status`, `/api/v1/blocking-protection`, `/api/v1/website-protection` |
| Distraction history | `/api/v1/distractions` |
| Preferences and data | `/api/v1/settings`, profile management, export, and cleanup routes |

H2 stores sessions and intervals, settings and timer profiles, blocking configuration, and durable event/log data. Flyway applies versioned migrations from [`backend/src/main/resources/db/migration`](backend/src/main/resources/db/migration). See the [persistence guide and schema](docs/data/Persistence.md).

Data lives outside the repository:

| Platform | Default directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%/FocusDesktop` |
| macOS | `~/Library/Application Support/FocusDesktop` |
| Linux | `$XDG_DATA_HOME/focusdesktop`, falling back to `~/.local/share/focusdesktop` |

Set `FOCUSDESKTOP_DATA_DIR` to override the directory. It also contains the installation's `api-token` file. Keep the data directory when upgrading if you want to preserve sessions and preferences.

## Tests and CI

Run backend verification from `backend/`:

```bash
./mvnw verify
```

Other useful Maven goals are `./mvnw spring-boot:run` to run the backend, `./mvnw test` for tests, and `./mvnw package` to create the JAR.

Run frontend checks from `frontend/`:

```bash
npm run build
npm run lint
npm test
npm run privacy:audit
```

After packaging the backend, `npm run smoke:tauri` opens the desktop app and checks sidecar integration. Packaged runtime checks use `npm run smoke:tauri:packaged`; see the [test strategy](docs/testing/TestStrategy.md) and [smoke guide](docs/testing/smoke.md).

[GitHub Actions](.github/workflows/build.yml) verifies the backend and frontend, then builds Windows x64, Linux x64, and macOS x64/ARM64 installers. Platform jobs exercise native protection behavior and packaged startup. The pipeline also checks bundled guardian entry points, Java runtime contents, and installer metadata. Native CI checks do not replace the manual browser and permission checks in the packaging guide.

## Privacy and security

Productivity records stay on the local computer. There is no required account, cloud sync, or advertising telemetry. Timer, history, settings, exports, and application monitoring work offline.

The API binds to loopback and uses bearer-token and local-origin checks. The desktop shell keeps its token in the Rust process; Vite injects it through the development proxy without putting it in browser code or the production bundle. Never commit the token, database, or exported personal data.

Website protection is an explicit network exception: after consent, the local proxy forwards requests from connected clients to their destinations. It does not decrypt HTTPS or require a custom certificate. Protection records target identities and outcomes rather than full URLs, window titles, credentials, or traffic payloads. Native guardians restore restrictions owned by FocusDesktop and preserve unrelated settings.

## Known limitations

- Native application discovery, permissions, and browser routing vary by OS and packaging format. Unresolved applications require manual rules; a verified browser connection does not establish coverage of every browser or profile.
- Website blocking depends on traffic reaching the configured proxy. Cached pages, custom routing, and unsupported clients may bypass that path. Remaining platform/browser acceptance work is tracked separately from implementation.
- Installer verification is still under review. Packages are not fully code-signed and notarized for public distribution.

## Documentation and contributing

Start with the [documentation index](docs/README.md) for requirements, use cases, architecture, domain and persistence models, sequence diagrams, and testing guides. Editable diagrams use PlantUML sources alongside rendered SVGs.

FocusDesktop is maintained by [Miguel Ribeiro](https://github.com/MiguelRibeiro1210). Bug reports, feature suggestions, and contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions, and pull request guidance, and use the repository's issue templates when reporting a problem or proposing a feature.

## License

FocusDesktop is licensed under the [MIT License](LICENSE).
