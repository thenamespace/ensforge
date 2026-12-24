## The Effect API

`@ensforge/sdk/effect` has the same modules and names as `@ensforge/sdk`. Use it only when the application is written
with Effect.

- Each asynchronous function returns an `Effect` that needs the `Ensforge` service instead of taking the client
  first: `Records.get({ name })`, not `Records.get(ens, { name })`. Pure functions and write constructors are the
  same functions in both APIs.
- Provide the service once at the entry point: `Ensforge.layer(options)`, `Ensforge.layerViem(client, options)`,
  `Wagmi.layer(config)` (from `@ensforge/sdk/effect/Wagmi`), or `Layer.succeed(Ensforge.Ensforge, ens)` for a client
  you already made. The service's value is the Promise API's client.
- Failures are in the error channel, as the same classes the Promise API rejects with. Reads fail with
  `EnsforgeError`, the union of every family; writes name their own families. Catch a
  family with `Effect.catchTag`, its reasons with `Effect.catchReason` and `Effect.catchReasons`. Retry with
  `Effect.retry({ while: (error) => error.isRetryable })`.
- Cancel by interrupting the fiber. The Effect functions take no `signal`.
- Watching is a `Stream`: `Name.watch` and `Event.watch`. `Indexer.paginate` pages through an indexer list.
- Writes are values. `Write.send(write)` and `Write.prepare(write)` take one write, a tuple of writes planned in order
  as one plan, or (`send`) a prepared plan.
- In tests, provide `DevnetClient.layer(l1)` from `@ensforge/testing` and run with `it.effect` from `@effect/vitest`.
