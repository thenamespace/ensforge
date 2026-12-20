---
"@ensforge/sdk": minor
---

HCA executors and the HCA route move from `@ensforge/hca` into `@ensforge/sdk`.

- `Hca.route(options)` is a `Write.Via`. Pass it as `via` to any write: `Write.send(ens, Records.set({ … }), { via: Hca.route() })`. It replaces `hca(options)`. Routes are never applied implicitly.
- The routed plan's `account` is the HCA. The owner's own steps (the HCA's deployment, token approvals, funding) go first in one `hca-setup` step marked `from: "signer"`.
- `Hca.execute({ calls })` replaces `hca.execute` and `hca.executeSync`. Without `via` the owner sends it and deploys the HCA first when needed.
- `HcaExecutor.owner()`, `HcaExecutor.bundler()` and `HcaExecutor.pimlico()` replace `owner()`, `bundler()` and `pimlico()`. `HcaExecutor.make()` replaces `defineExecutor()`.
- `HcaExecutor.make` in the Effect API takes Effect members. Its error type is added to `Hca.route`'s, and so to `Write.send`'s. In the Promise API, a member that rejects with something other than an ensforge error fails with `HcaError` `HcaExecutionFailed`.
- The route picks the first executor whose capabilities fit the write. When none fits it fails with `HcaError` `HcaExecutorUnsupported`, which lists what the write needs.
- `Write.resume` of a plan an HCA route sent needs the same route as `via`, or it fails with `PlanError` `PlanRouteRequired`.
- New plan warning `HCA_WRAPPER_APPROVAL`: the HCA becomes the owner's NameWrapper operator.
