# ADR-006: Typed rules and deterministic policy evaluation

**Status:** Accepted

**Decision date:** 2026-11-26; consolidated 2026-12-06

## Context

Application and website restrictions need different identities, predictable
precedence, and a history that survives rule edits. OS permissions and browser
access must not become dependencies of domain evaluation.

## Decision

Use one `BlockingPolicy` aggregate owning immutable typed `BlockingRule` values.
Rules select `LOG`, `WARN`, or `BLOCK`; only enabled rules participate. Pure
policy evaluation receives observations from adapters and makes no OS, network,
or persistence calls.

Applications use a declared platform and executable path, namespaced application
ID, or process name. Matching precedence is path, application ID, then process
name. Websites use normalized DNS domains including subdomains at a dot boundary;
the most specific matching domain wins. Reject duplicate canonical targets
rather than resolving ties by insertion order.

Keep configured rules separate from `DistractionLog`, a derived read model of
immutable detection and outcome snapshots. Commit detection before native
enforcement, and record success only after confirmation. Event replay updates
history; it must never repeat OS/browser commands.

## Consequences

- Saving a rule does not grant permission or establish active protection.
- Application and website decisions are independent; a site rule does not
  suspend the browser application.
- Monitoring and enforcement require a running, unexpired work interval and
  current consent. Recheck eligibility before acting.
- One policy keeps the initial model small; reusable blocking profiles remain
  future work.
- Detailed normalization belongs in the [domain model](../DM/DomainModel.md#32-distraction-control--blockingpolicy),
  request shapes in the [API reference](../api/RESTAndWebSocket.md#5-blocking-rules-phase-2),
  and transaction/projection behavior in [persistence](../data/Persistence.md).
