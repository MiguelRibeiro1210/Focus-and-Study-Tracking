# ADR-011: Consented loopback proxy with persistent browser routing

**Status:** Accepted; native browser coverage remains an acceptance task

**Decision dates:** 2026-11-26 (proxy), 2026-11-27 (persistent routing); consolidated 2026-12-06

## Context

Website rules must restrict the matched domain without suspending the browser,
installing an extension, or decrypting HTTPS. Hosts-file entries cannot represent
arbitrary subdomains, and launch-only proxy flags do not survive normal browser
relaunches or reliably configure an already-running browser.

## Decision

Use a loopback HTTP proxy and PAC routing. After separate explicit consent, the
proxy may forward client-requested traffic to its destination. This is the
narrow exception to [ADR-001](ADR-001-LocalFirst.md): no autonomous remote
requests, telemetry, HTTPS decryption, custom certificates, or traffic-payload
storage. Forwarding consent is independent of application-suspension consent.

Evaluate committed work eligibility and domain rules in the proxy, rather than
in a cached PAC script. Deny matching HTTP requests and HTTPS CONNECT tunnels
before contacting the upstream destination; recheck existing tunnels when
eligibility or policy changes. Allowed requests pass through normally.

Automatic connection uses persistent native browser policies and/or system PAC
settings, reused across sessions and browser relaunches while protection is on.
Windows uses per-user configuration, Linux native-browser policies require
PolicyKit authorization, and macOS network-service changes require administrator
authorization. Never force-close browsers or overwrite conflicting managed proxy
settings. The old Brave launch route remains API compatibility only.

Retain a stable installation-owned loopback endpoint, but require a fresh browser
verification challenge per listener. Applied settings or a running browser are
not proof of routing. A successful check covers the requesting client, not every
browser or profile.

Independent guardians journal prior values and restore only still-owned settings
on disable, disconnect, lease expiry, or parent death. Stop forwarding immediately
on consent revocation. Require explicit restoration acknowledgement; a helper
exit alone is not proof. Preserve user changes, restore other owned policies
independently, and expose pending recovery with an explicit retry.

## Consequences and limits

- HTTPS stays encrypted; a denied tunnel produces a browser connection/proxy
  error rather than an injected HTTPS block page.
- Browsers and other apps using the proxy can forward traffic; the proxy cannot
  reliably infer a client's executable from a request.
- Linux policy scope can affect all users/profiles and show a managed-browser
  notice. Permission scope must be explained before enabling protection.
- Cached pages, custom proxy overrides, sandboxed packages, and unverified
  browser variants limit coverage. Firefox can require an initial restart.
- Fresh consent is required when migrating from narrower launch-only/forwarding
  permissions. Saved rules are preserved.
- [Architecture](../SystemArchitecture/Architecture.md#45-website-routing-and-restoration)
  owns routing and helper mechanics; the [API](../api/RESTAndWebSocket.md#website-protection-fst-050)
  owns consent/status fields; [tests](../testing/TestStrategy.md#10-blocking-verification)
  own verification procedures and known evidence gaps.

## References

- [Chromium ProxySettings](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/policy/resources/templates/policy_definitions/Miscellaneous/ProxySettings.yaml)
- [Edge ProxySettings](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/ProxySettings)
- [Firefox proxy policy](https://firefox-admin-docs.mozilla.org/reference/policies/proxy/)
