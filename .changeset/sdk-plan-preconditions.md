---
"@ensforge/sdk": minor
---

A plan step can carry `preconditions`: reads it was planned against. Sending runs them right before the step and fails with `PlanError` (`PlanStale`) when one changed. A step that attaches a subregistry uses one, so a prepared plan no longer overwrites a subregistry attached after it was prepared.
