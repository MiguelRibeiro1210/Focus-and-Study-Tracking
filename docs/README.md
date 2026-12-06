# FocusDesktop Documentation

> Local-first desktop productivity environment for tracking focus sessions,
> blocking digital distractions and understanding work habits without sending
> personal data to the cloud.

This directory is the entry point for the project documentation. It is written
for contributors, reviewers and future maintainers. The diagrams are PlantUML
sources (`.puml`) with rendered SVG versions (`.svg`); the PlantUML files are
the source of truth.

## Documentation map

| Area | Document | What it answers |
|---|---|---|
| Requirements | [Vision](requirements/Vision.md) | Why the product exists, for whom, and what is in/out of scope |
| Requirements | [Functional requirements](requirements/FunctionalRequirements.md) | What the system must do, with priorities and acceptance criteria |
| Requirements | [Non-functional requirements](requirements/NonFunctionalRequirements.md) | Privacy, performance, reliability, portability and quality targets |
| Requirements | [Traceability](requirements/Traceability.md) | How requirements map to use cases, diagrams and project-board tasks |
| Architecture | [System architecture](SystemArchitecture/Architecture.md) | Containers, layers, runtime flows, deployment and privacy model |
| Architecture | [System architecture diagram](SystemArchitecture/SystemArchitecture.svg) | Visual overview of the hybrid desktop architecture |
| Use cases | [Use case catalogue](UseCases/UseCases.md) | Actors, use case catalogue and detailed specifications |
| Use cases | [Use case diagram](UseCases/UseCases.svg) | Actor/use-case overview |
| Domain | [Domain model](DM/DomainModel.md) | Bounded contexts, aggregates, value objects, invariants and events |
| Domain | [Domain model diagram](DM/DM.svg) | Conceptual domain model |
| Domain | [Session state machine](StateMachines/FocusSessionState.svg) | Allowed focus-session transitions |
| Sequences | [Sequence diagrams](SD/SequenceDiagrams.md) | Use-case flows with controllers, use cases, domain and adapters |
| Sequences | [System sequence diagrams](SSD/SystemSequenceDiagrams.md) | Actor/system black-box interactions |
| API | [REST and WebSocket API](api/RESTAndWebSocket.md) | Endpoints, DTOs, errors and live timer events |
| Data | [Persistence](data/Persistence.md) | Schema, indexes, transactions, retention and migrations |
| Quality | [Test strategy](testing/TestStrategy.md) | Test levels, privacy audit, coverage and CI gates |
| Quality | [Packaging verification](testing/packaging.md) | Packaged runtime checks and clean-install steps across supported platforms |
| Decisions | [ADR-001 Local-first](decisions/ADR-001-LocalFirst.md) | Why the product never depends on a cloud service |
| Decisions | [ADR-002 Spring Boot sidecar](decisions/ADR-002-SpringBootSidecar.md) | Why the core engine is a local Java process |
| Decisions | [ADR-003 Tauri vs Electron](decisions/ADR-003-TauriVsElectron.md) | Desktop shell choice and trade-offs |
| Decisions | [ADR-004 DDD layering](decisions/ADR-004-DDD-Layering.md) | Dependency rule and package structure |
| Decisions | [ADR-005 H2 vs SQLite](decisions/ADR-005-H2VsSQLite.md) | Local database choice for the MVP |
| Decisions | [ADR-006 Typed rules](decisions/ADR-006-distraction-model.md) | Why rules are typed, deterministic and separate from history |
| Decisions | [ADR-010 Application suspension](decisions/ADR-010-ApplicationSuspension.md) | Why protection suspends observed instances with owned recovery |
| Decisions | [ADR-011 Website protection](decisions/ADR-011-WebsiteProtection.md) | Why the consented proxy uses persistent routing and explicit restoration |
| Reference | [Glossary](glossary.md) | Ubiquitous language and technical terms |

## Reading paths

**New contributor**

1. [Vision](requirements/Vision.md)
2. [System architecture](SystemArchitecture/Architecture.md)
3. [Domain model](DM/DomainModel.md)
4. [Use case catalogue](UseCases/UseCases.md)
5. The relevant sequence diagram in [`SD/`](SD/)
6. [Test strategy](testing/TestStrategy.md)

**Backend developer**

1. [Domain model](DM/DomainModel.md)
2. [System architecture](SystemArchitecture/Architecture.md)
3. [REST and WebSocket API](api/RESTAndWebSocket.md)
4. [Persistence](data/Persistence.md)
5. [ADR-004 DDD layering](decisions/ADR-004-DDD-Layering.md)

**Frontend developer**

1. [System architecture](SystemArchitecture/Architecture.md)
2. [Use case catalogue](UseCases/UseCases.md)
3. [REST and WebSocket API](api/RESTAndWebSocket.md)
4. [System sequence diagrams](SSD/SystemSequenceDiagrams.md)

**Reviewer / architect**

1. [Vision](requirements/Vision.md)
2. [Non-functional requirements](requirements/NonFunctionalRequirements.md)
3. [Architecture](SystemArchitecture/Architecture.md)
4. [ADRs](decisions/)
5. [Traceability](requirements/Traceability.md)

## Diagram conventions

- **Source of truth:** every `.svg` has a sibling `.puml`. Edit the `.puml`,
  then regenerate the SVG.
- **Titles:** diagrams start with `title <Type> - <Subject>` so they remain
  identifiable when exported.
- **Identifiers:** requirements use `FR-*` / `NFR-*`, use cases use `UC-*`,
  architecture decisions use `ADR-*`, and project-board tasks use `FST-*`.
- **Phases:** `MVP` is the first usable release; `Phase 2` covers distraction
  blocking; `Phase 3` covers content intelligence and is documented as future
  scope.
- **Layers:** diagrams use the DDD names *Domain*, *Application* and
  *Infrastructure* consistently.
- **Sequence diagrams:** messages are numbered (`autonumber`), error paths are
  explicit (`alt`/`else`), and transactional outbox events are dispatched only
  after the domain transaction commits.
- **Colours:** use the default PlantUML palette with light grey fills for print readability.

## Blocking documentation ownership

| Question | Source of truth |
| --- | --- |
| How do I set it up? | [Project README](../README.md#blocking-setup) |
| What can the learner do? | [Use cases](UseCases/UseCases.md) and [requirements](requirements/FunctionalRequirements.md#6-distraction-control-phase-2) |
| How are identities normalized and matched? | [Domain model](DM/DomainModel.md#32-distraction-control--blockingpolicy) |
| How do discovery, native adapters, guardians and routing work? | [Architecture](SystemArchitecture/Architecture.md#43-distraction-control) |
| What are request/response shapes and errors? | [API](api/RESTAndWebSocket.md#5-blocking-rules-phase-2) |
| How are rules and immutable logs stored or deleted? | [Persistence](data/Persistence.md) |
| What is tested and what still needs native acceptance? | [Test strategy](testing/TestStrategy.md#10-blocking-verification) |
| Why were the main design choices made? | ADR-006, ADR-010 and ADR-011 above |

ADRs retain decisions and trade-offs. API details, UI behavior, test commands,
and implementation histories do not need separate decision records. The older
blocking delivery ADRs were consolidated into these references; their original
versions remain in Git history. Existing decision numbers are retained so
historical references stay understandable.

Phase labels describe roadmap origin, not proof that every feature in a phase
is pending or fully verified. Runtime implementation and native acceptance are
separate; read the current limitations before claiming platform coverage.

## Related documents

- [Project README](../README.md) — product overview and setup instructions
- [Project board](../PROJECT_BOARD.md) — task tracking with `FST-*` identifiers
- [Contributing](../CONTRIBUTING.md) — development and review conventions
