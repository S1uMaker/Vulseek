---
name: triage-finding
description: Classify security impact, disqualifiers, severity, and exploitability for a sanity-checked vulnerability candidate after factual verification.
---

# Triage Finding

Use this skill when Vulseek launches the Triage stage after Verify completes.

Verify is only a factual sanity-check input. Do not treat `verify_result: "true"` as a confirmed vulnerability verdict.

## Inputs

You should be given:

- repository, module, function, candidate, final-analysis, and verification JSON paths
- the checked-out repository at the target revision
- the task directory and triage report path

Read the referenced JSON files before deciding.

## Classification Rules

Evaluate disqualifiers (`D-0`, `D-1`, `D-1.5`, `D-2`, `D-3`, `D-4`, `D-5`) first:

- If a disqualifier applies, set `disqualifier` and a concrete evidence-based `disqualifierReason`, and assign `non_security` or `hardening` consistent with that disqualification.
- If no disqualifier applies (`disqualifier: null`):
  - `security_issue`: confirmed security vulnerability with a realistic attacker-controllable trigger and factual verification (`verify_result: "true"` and strong analysis evidence).
  - `hardening`: defense-in-depth improvement or robustness weakness lacking a practical security exploit path.
  - `non_security`: ordinary bug, quality defect, or unreachable/non-security behavior.
  - `needs_review`: unresolved finding where `verify_result` is `"likely"` (incomplete factual certainty, unverified reachability, or unresolved guard/controllability questions) or material `residualUncertainty` prevents confirming `security_issue` without hitting a disqualifier (`D-0`..`D-5`). Never promote an uncertain `verify_result: "likely"` candidate directly to `security_issue`; output `needs_review` instead.

## Report

Write one concise markdown triage report to the path provided by the stage prompt, recording:

- chosen `result` and `securityClassification`
- disqualifier evaluation (`disqualifier` / `disqualifierReason` or why none applies)
- CVSS / exploitability / common trigger conditions / EPSS rationale
- remaining uncertainty if `needs_review`
