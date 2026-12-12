---
name: verify-finding
description: Sanity-check a critic-approved vulnerability analysis by confirming whether its factual claims, code paths, symbols, data-flow descriptions, trigger conditions, and preconditions exist or basically hold. Do not decide security impact, exploitability, CVSS, EPSS, or issue-report readiness.
---

# Verify Finding

Use this skill when Vulseek launches the Verify stage for a candidate whose final analysis result is already available.

Verify is a fact-checking stage. It is not a security triage stage.

## Inputs

You should be given:

- repository, module, function, candidate, and final-analysis JSON paths
- the prior analysis report path
- the checked-out repository at the target revision
- the task directory and verify report path

Read the referenced JSON files before making a conclusion.

## Objective

Decide whether the factual basis of the analysis holds under **active adversarial counter-example checking**:

1. The referenced files, functions, symbols, and line ranges exist.
2. The described control flow or data flow is present and actually executes in the repository (not dead, test-only, or unreachable code).
3. The claimed trigger conditions and preconditions hold and are not blocked by earlier validation, sanitization, escaping, authentication, authorization, or framework protections.
4. Search explicitly for **counter-examples** before accepting: check callers/entrypoints for reachability, check guards/auth decorators on the route or call chain, check sanitizers/validators/encoders between source and sink, and verify whether the alleged input is truly attacker-controllable.
5. Any contradictions, blockers, or missing facts are identified clearly.

Do not decide:

- whether the finding is a vulnerability
- whether it is exploitable
- whether it is API misuse
- whether maintainers would accept it as security
- CVSS, EPSS, severity, or disclosure likelihood
- PoC, Docker reproduction, issue draft, or exploit artifacts

Those decisions belong to Triage.

## Result Values

Return one of:

- `true`: core facts, reachability, paths, code locations, lack of blocking guards/filters, and trigger conditions are all checked and materially support the analysis. Never return `true` when the upstream analysis result is `likely_vulnerability` or `plausible_but_unproven` (keep at `likely` or downgrade to `false`).
- `likely`: most core facts hold, but reachability, controllability, guard bypass, or trigger uncertainty remains without a decisive refutation.
- `false`: a counter-example or refutation holds (e.g., unreachable/dead/test-only path, effective auth/filter/validation blocks the path, input is not attacker-controllable, or a central cited symbol/flow is contradicted).

## Report

Write one concise markdown report to the path provided by the stage prompt.

The report should include:

- checked files/symbols
- confirmed facts
- contradicted or missing facts
- trigger/precondition assessment
- residual uncertainty

Populate `evidenceBundle` with concise evidence that supports or contradicts the factual sanity check. Populate `residualUncertainty` with any remaining unknowns.

Do not write a separate machine-readable result file unless the stage prompt explicitly requires it.
