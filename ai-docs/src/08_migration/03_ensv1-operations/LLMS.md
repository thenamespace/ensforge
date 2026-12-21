# ENSv1 operations

An unwrapped `.eth` name on ENSv1 has a registrant, who holds its token, and a manager, whom the ENS registry names.

- `Name.setManager({ name, manager })` hands the registry record on.
- `Name.reclaim({ name })` points the registry record back at the registrant, or at `owner`.
- `Name.setTtl({ name, ttl })` sets how long resolvers may cache the name's records, in seconds.
- ENSv2 names fail with `NameError` (`UnsupportedProtocol`). So does a wrapped name for `setManager` and `reclaim`.

## Changing an ENSv1 name's manager and TTL

An unwrapped `.eth` name on ENSv1 has a registrant, who holds the token, and
a manager, whom the ENS registry names and who sets the resolver, the TTL
and subnames. Hand the manager role on, take it back, and set the TTL.

```ts
import { type Ensforge, Name, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { registrant, manager } = await Name.get(ens, { name })
  if (registrant === null || manager === null) throw new Error(`${name} is not an unwrapped ENSv1 name`)

  // Writes are made without reading anything. These three are sent with
  // `Write.send` like any other; here they are planned to show who may send
  // them.
  const delegate = Name.setManager({ name, manager: "0x000000000000000000000000000000000000dEaD" })
  // The registrant points the registry record back at themselves.
  const takeBack = Name.reclaim({ name })
  // How long resolvers may cache the name's records, in seconds.
  const ttl = Name.setTtl({ name, ttl: BigInt(3600) })

  // The registrant may hand the manager role on and reclaim it. The manager
  // sets the TTL. A wrapped name, an ENSv2 name or another account rejects
  // before anything is signed, with `NameError` (`UnsupportedProtocol`) or an
  // `AuthorizationError`.
  const plans = await Promise.all([
    Write.prepare(ens, delegate, { account: registrant }),
    Write.prepare(ens, takeBack, { account: registrant }),
    Write.prepare(ens, ttl, { account: manager })
  ])

  return plans.map((plan) => ({ operation: plan.operation, account: plan.account }))
}
```
