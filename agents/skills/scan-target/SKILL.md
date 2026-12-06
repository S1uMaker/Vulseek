---
name: scan-target
description: Inspect one generic vulnerability-mining target and emit concrete candidate findings for later analysis.
---

# Scan Target

## Purpose

Inspect one assigned target and collect concrete vulnerability candidates across all applicable security classes.

A candidate is not a confirmed vulnerability. It is a concrete suspicious source, check, sink, or boundary that deserves deeper analysis.

## Workflow

1. Read `/task/inputs/repository.json`, `/task/inputs/module.json`, `/task/inputs/threat-model.json`, `/task/inputs/target.json`, and `/task/output.schema.json`.
2. Inspect the target source and immediate framework/runtime context in `/workspace/repo`.
3. Reconstruct attacker inputs, trust boundaries, and sensitive sinks.
4. Look for missing, weak, misplaced, or inconsistent security checks across applicable classes.
5. Emit **at most 2–3 distinct, highest-impact candidate artifacts** under `/task/candidates/<candidate-id>.json`, assigning each its evidence-backed vulnerability type.
6. Return `{ "candidates": [] }` when no high-signal candidate is found — returning an empty list is far better than emitting speculative or API-contract noise.

## Vulnerability Lens

Use the target kind, module, threat model, attacker inputs, and sinks to determine which vulnerability classes apply. Do not invent findings from generic keywords, and keep each candidate tied to a distinct root cause.

## Candidate Standard

Emit a candidate only when there is concrete source-backed suspicion of a **real product bug under valid or attacker-controlled inputs**. Explain:

- attacker input or trust boundary
- missing or weak check
- affected sink or security decision
- relevant file and line when available
- why deeper analysis is needed

Set `candidate.vulnerabilityType` to the concrete vulnerability class supported by the evidence.

**High-Signal Filter — Do NOT emit noise candidates for:**
- Standard caller-contract preconditions in C/native APIs where the caller itself supplies invalid memory metadata (e.g., passing a non-NUL-terminated pointer to a `const char *` API, passing `buffer_length` larger than the real allocation to a `(ptr, len)` API, or mutating a single-threaded library concurrently when thread safety is not claimed).
- Pure specification/strictness quirks (e.g., lenient grammar acceptance or embedded `\u0000` in C strings) that do NOT cause memory corruption, crash/DoS, privilege escalation, auth bypass, or a concrete security boundary violation.
- Multiple duplicates of the same root cause in the same function/loop — merge them into one strongest candidate.

**Prioritize concrete, high-impact bugs such as:**
- Missing NULL or OOM checks in public APIs or internal helpers that lead to NULL pointer dereference / crash (`CWE-476`) under reachable inputs (e.g., `NULL` argument or malformed structured input where not explicitly forbidden).
- Heap/stack out-of-bounds read/write (`CWE-125`, `CWE-787`, `CWE-122`), use-after-free / double-free (`CWE-416`, `CWE-415`) on mutation/reference/error-cleanup paths, integer overflow in allocation sizing (`CWE-190`), and unbounded recursion/stack exhaustion (`CWE-674`).
- Auth/authz bypass, injection, path traversal, SSRF, deserialization, or cryptographic flaws in web/service targets.

Do not emit candidates from generic keywords alone.
Do not claim final exploitability.

## Candidate Artifact Format & Boundaries

Stay near the assigned target. Inspect direct helpers, route registration, middleware, model/policy checks, config, and nearby sinks as needed, but do not rescan the whole repository.

**Never browse `/scan-context` or other scan jobs' directories.** Everything you need is in `/task/inputs/`, `/task/output.schema.json`, and `/workspace/repo`. Write each candidate JSON to `/task/candidates/<id>.json` with required fields: `id`, `functionId` (`null`), `targetId`, `targetKind`, `title`, `description`, `filePath`, `line`, `vulnerabilityType`, `confidence`, `score`, `claim`, `rootCauseKey`, `evidence` (array of Evidence objects with `id`, `kind`, `summary`, `filePath`, `line`, `symbol`, `command`, `artifactPath`, `observation`, `supports`, `contradicts`, `confidenceImpact`), `attackerControl`, `affectedSink`, `preconditions`, `quickDisproofAttempt`, `needsFuzzing`, `needsManualAnalysis`.

Do not run builds, tests, package managers, fuzzers, network commands, or external lookups.

## Validation

Before finishing, ensure candidate artifacts and the returned manifest validate against the injected schemas.
