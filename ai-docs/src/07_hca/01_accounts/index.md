---
title: "HCA accounts"
description: "Predicting, reading and verifying an owner's HCA, routing writes through it, and its upgrades and governance."
---

The `Hca` module reads an owner's HCA and sends writes as it.

- `Hca.predictAddress(ens, { owner })` computes the HCA's address without a request. It is the same before and after
  deployment.
- `Hca.get` reads the account: `deployed`, `implementation`, `sessionNonce`, and the failed checks in `problems`.
  `Hca.verify` rejects with `HcaError` (`HcaNotVerified`) when a check fails.
- `Hca.deploy()` deploys the signer's HCA. Routes deploy an undeployed HCA themselves.
- `Write.send(ens, write, { via: Hca.route() })` sends any write's calls as the signer's HCA. A route is never applied
  implicitly. The plan's account becomes the HCA. The call's `account` signs, else the client's.
- The HCA's own ETH and tokens are spent first. The owner adds what it lacks, unless `funding: "none"`.
- `Hca.execute({ calls })` makes plain calls from the HCA, in order and atomically.
- `Hca.getUpgrade` says whether the HCA may upgrade to an implementation, and `Hca.upgrade` upgrades it.
  `HcaGovernance` reads and changes which implementations the factory deploys and the upgrade set approves.
