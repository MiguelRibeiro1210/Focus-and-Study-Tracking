# ADR-010: Suspend observed application instances with owned recovery

**Status:** Accepted

**Decision date:** 2026-11-26; consolidated 2026-12-06

## Context

Application rules should interrupt distracting work without terminating the
learner's applications or losing unsaved data. Restoration must survive backend
disconnects and preserve restrictions created by other tools.

## Decision

After explicit application-protection consent, monitor only the foreground
application during running, unexpired work intervals. Suspend the observed
process instance for `BLOCK`; `LOG` records detection and `WARN` also produces
local feedback. Do not scan and suspend every process with the same name or
package identity. Keep monitoring in the backend on a scheduler independent of
the timer.

Use an independent guardian with recorded ownership and PID/start-time checks.
Unix adapters use SIGSTOP/SIGCONT and refuse externally stopped processes.
Windows retains and reverses only its own thread-suspension increments. Exclude
the backend, guardian, desktop shell, their ancestors, and critical OS processes.
No database transaction lock spans a native suspension call.

Reconcile restrictions every 500 ms. Release them when work eligibility ends,
rules or consent change, state becomes unavailable, or the backend disconnects.
The guardian restores on EOF or a missing-heartbeat lease of 15 seconds; native
operations can extend completion time. Recover stale owned journals on startup.

## Consequences and limits

- Temporary suspension preserves application state but requires platform access.
  Capability and permission failures remain explicit; the timer stays usable.
- Recheck eligibility before and after suspension; confirm enforcement before
  emitting success. Retain recovery obligations when cleanup fails.
- Unix identity checks and signals have a narrow unavoidable race. Concurrent
  external stop controllers are outside the ownership model.
- A forced guardian kill cannot guarantee immediate restoration on every OS.
  An unconfirmed Windows suspension increment must not be guessed: preserve
  the recovery journal and report manual recovery through Resource Monitor.
- [Architecture](../SystemArchitecture/Architecture.md#44-application-monitoring-and-recovery)
  owns platform mechanics; [tests](../testing/TestStrategy.md#10-blocking-verification)
  distinguish fixture checks from native platform acceptance.

## References

- [Windows SuspendThread](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-suspendthread)
- [Windows ResumeThread](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-resumethread)
