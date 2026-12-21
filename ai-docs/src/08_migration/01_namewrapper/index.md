---
title: "The NameWrapper and fuses"
description: "Reading a wrapped name's fuses, wrapping and unwrapping, burning fuses, and syncing NameWrapper expiries."
---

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
