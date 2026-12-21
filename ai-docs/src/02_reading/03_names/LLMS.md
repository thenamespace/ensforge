# Reading a name's state

The `Name` module reads a name's state and works with names as text.

- `Name.get` reads the state of a name wherever it lives: ENSv1, ENSv2, an L2 namespace, or a parent's off-chain or
  wildcard resolver. `kind` says where and how it is held, and `status` whether it is registered.
- `owner` is who controls the name. ENSv1 names also have a `manager` (the registry owner) and, for `.eth`
  second-level names, a `registrant`.
- `expiry` excludes the grace period. `resolvesUntil` is when the name stops resolving, ancestors included.
- `Name.getLabel` recovers a label that is known only by its labelhash, from ENSv2's LabelStore.
- `Resolver.get` describes the resolver that serves a name. `Permission.explain` says who may change it, and why.

The pure helpers come in pairs: `Name.normalize` returns a `Result`, and `Name.normalizeUnsafe` throws an
`InputError` (`InvalidName`). The same holds for `beautify`, `namehash`, `labelhash`, `dnsEncode`, `parse` and
`toTokenId`. Normalize user input before you hash it or compare it, and show the `beautify` form.

## Reading a name's state

Read who holds a name, when it expires and where it lives, in one call. The
same fields describe ENSv1, ENSv2 and L2 names.

```ts
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const state = await Name.get(ens, { name })

  // Unix seconds as a `bigint`, or `null` for a name that never expires.
  const toDate = (seconds: bigint | null) => seconds === null ? null : new Date(Number(seconds) * 1000)

  return {
    // `v1-unwrapped`, `v1-wrapped`, `v2-native`, `v2-migrated`, `l2`, … It
    // tells the app which screens apply, such as fuses for wrapped names.
    kind: state.kind,
    // `registered`, `grace`, `expired`, `available`, `reserved`, or
    // `external` for a name its parent's namespace manages.
    status: state.status,
    owner: state.owner,
    // Registration ends at `expiry`. The holder can still renew it until
    // `gracePeriodEnd`.
    expiry: toDate(state.expiry),
    gracePeriodEnd: toDate(state.gracePeriodEnd),
    // When the name stops resolving: the earliest expiry among the name and
    // the ancestors it depends on.
    resolvesUntil: toDate(state.resolvesUntil),
    // The resolver set on the name itself. A name served by an ancestor's
    // resolver has `inheritedResolver` instead.
    resolver: state.resolver ?? state.inheritedResolver,
    available: state.available
  }
}
```

## More examples

- **[Recovering a label from its hash](./10_labels.ts)**:
  Events and contracts often know a label only by its labelhash, shown as
  `[<hash>]`. ENSv2 registries record each label they register, so
  `Name.getLabel` can turn the hash back into text.
- **[Checking a name a user typed](./20_user-input.ts)**:
  Normalize input before you look it up, show the beautified form, and say
  what is wrong with a name ENSIP-15 rejects.
- **[Hashing and encoding a name](./21_hashes.ts)**:
  Contracts identify names by hashes, not text. Compute the namehash, the
  labelhash, the DNS wire format and the `.eth` registrar token ID.
- **[Describing a name's resolver](./30_resolver.ts)**:
  Find which resolver serves a name, what kind it is, who may write to it and
  which records it supports, before you show an edit form.
- **[Explaining who may change a name](./40_permissions.ts)**:
  List each action that applies to a name, the rule behind it and the
  accounts that may perform it. The rules follow the name's model: the
  registry, the `.eth` registrar, the NameWrapper, or ENSv2 roles.
