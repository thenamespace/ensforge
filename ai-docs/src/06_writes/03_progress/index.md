---
title: "Progress and resume"
description: "Where sent plans keep their progress, resuming an interrupted send, and recording transactions sent outside ensforge."
---

A send saves its progress after every submission, so an interrupted write resumes instead of sending twice.

- The client's `storage` keeps progress: `Plan.memoryStorage()` by default, `Plan.localStorage(key)` in a browser, or
  any object with `get`, `set`, `delete` and `list`. A store that fails never fails the write.
- An error from a send carries the plan's id in `planId` once the plan was saved.
- `Write.getProgress(ens, { id })` reads one plan's progress: its status (`pending`, `completed` or `failed`) and the
  transaction hashes of the steps submitted. `Write.listProgress` lists them, filtered by `account` and `status`.
- `Write.resume(ens, { id })` confirms the submitted steps, waits for a pending one, and sends the rest. When it cannot
  read whether a submitted step landed, it fails instead of sending the step again. A plan sent through a route resumes
  only with the same `via`.
- Nothing locks a plan: resume it in one place at a time, or a step can be sent twice.
- `Write.reconcile(ens, { id, step, hash })` records a transaction sent for a step outside ensforge, so resuming
  confirms it instead of sending the step again.
