# The NameWrapper and fuses

The `Wrapper` module covers ENSv1's NameWrapper. A fuse is a bit that, once burned, restricts what can be done with a
wrapped name until its NameWrapper expiry.

- `Wrapper.getFuses(ens, { name })` reads the holder, the burned fuses and the expiry; `null` when no NameWrapper
  holds the name.
- `Wrapper.fuses`, `Wrapper.hasFuse`, `Wrapper.encodeFuses` and `Wrapper.decodeFuses` convert between fuse names and
  masks.
- `Wrapper.wrap` and `Wrapper.unwrap` wrap and unwrap a name. `cannotUnwrap` locks it in the NameWrapper.
- `Wrapper.setFuses` burns the holder's fuses. `Wrapper.setChildFuses` burns a subname's fuses as its parent, and
  `parentCannotControl` emancipates the subname.
- `Wrapper.sync({ names })` sets the NameWrapper expiry of wrapped `.eth` names to their registrar expiry plus the grace period. It clears
  the `wrapper-out-of-sync` migration blocker.

## Reading a wrapped name's fuses

Read who holds a wrapped name in the NameWrapper, which fuses are burned,
and when the wrapper expires it. Check fuses by name before offering an
action they forbid.

```ts
import { type Ensforge, Wrapper } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` when no NameWrapper holds the name, such as an unwrapped or an
  // ENSv2 name.
  const data = await Wrapper.getFuses(ens, { name })
  if (data === null) return { wrapped: false }

  return {
    wrapped: true,
    // `null` once the name expired after its parent gave up control.
    holder: data.owner,
    // The burned fuses by name, such as `"cannotUnwrap"`. The NameWrapper reads
    // every fuse as unburned once the name expires.
    burned: data.burned,
    // `parentCannotControl` means the parent can no longer replace the name
    // or burn its fuses: the name is emancipated.
    emancipated: Wrapper.hasFuse(data.fuses, "parentCannotControl"),
    // Locked: it can no longer leave the NameWrapper until it expires.
    locked: Wrapper.hasFuse(data.fuses, "cannotUnwrap"),
    canTransfer: !Wrapper.hasFuse(data.fuses, "cannotTransfer"),
    // Seconds since the epoch. For a `.eth` second-level name, its registrar
    // expiry plus the 90-day grace period.
    expiry: data.expiry
  }
}
```

## More examples

- **[Wrapping a name and burning fuses](./10_wrap.ts)**:
  Wrap an ENSv1 name in the NameWrapper, burning fuses in the same call, and
  preview the result before the owner signs. A burned fuse cannot be restored
  until the name expires.
