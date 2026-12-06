---
name: attack-surface-model
description: Build a module-level attack surface and threat model for generic vulnerability mining across web, service, worker, CLI, config, parser, and native-code modules.
---

# Attack Surface Model

## Purpose

Model one repository module as an attack surface. This is not a finding stage.

The output should explain where untrusted input enters, which boundaries it crosses, what assets and sinks matter, and which vulnerability classes should drive target identification.

## Inputs

Read the repository and module JSON paths from the stage prompt before inspecting source.

Expected inputs:

- repository artifact
- module artifact
- checked-out source tree
- runtime output schema

## Workflow

1. Read repository and module artifacts.
2. Inspect the module files listed in the module artifact.
3. Identify runtime context and framework conventions.
4. Identify entrypoints, attacker inputs, trust boundaries, sensitive assets, and sink classes.
5. Record assumptions and limitations when source evidence is incomplete.
6. Write `/task/outputs/module-threat-model.json`.
7. Return the manifest required by the prompt.

## Modeling Guidance

Do not assume C/C++ or function-centric code. Fit the module:

- Web apps: routes, middleware, controllers, API routes, server actions, resolvers, views, session/auth/CORS/security config.
- Services and workers: queue handlers, scheduled jobs, webhook handlers, RPC handlers, background processors.
- Data and rendering: database boundaries, ORM calls, template rendering, serialization, file upload/download/static serving.
- Native code: parser entrypoints, protocol state, memory/resource lifecycle, crypto, FFI, bindings.
- Operational code: CLI commands, deployment/security config, package scripts, plugin/tool execution.

Prefer source-backed facts over generic lists. Keep the model compact but useful for target identification.

For `likelyVulnerabilityClasses`, emit **at most 3–5 broad, non-overlapping high-value vulnerability classes** for the module (fewer for small modules). Downstream `identify-target` fans out one full task per class, so group closely related bug families that touch the same functions instead of splitting them into 8–10 granular variants (for example, group heap buffer overflow / out-of-bounds read / off-by-one into one memory-bounds class; group use-after-free / double free into one memory-lifecycle class; omit low-impact noise such as minor error-path memory leaks unless clearly exploitable). Avoid empty arrays and duplicates.

## Boundaries

Do not emit vulnerability candidates, rule plans, exploit claims, or final findings.
Do not run builds, tests, package managers, fuzzers, network commands, or external lookups.

## Validation

Before finishing, ensure the threat model JSON and returned manifest validate against the injected schemas.
