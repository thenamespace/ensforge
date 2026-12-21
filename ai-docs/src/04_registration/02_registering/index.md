---
title: "Registering names"
description: "Commit and reveal in one write, records and a primary name at registration, committing first, and resuming."
---

`Registration.register` returns a write. `Write.send(ens, Registration.register({ names, duration }))` plans it, checks
it and sends it with the client's wallet.

- The plan commits, waits `MIN_COMMITMENT_AGE + 1` seconds of chain time, then registers: a registration takes a
  minute or more. Its steps are `commit`, `register`, `records` when the records go to a resolver other than the
  signer's shared one, and `primaryName`.
- Every check runs before the first wallet prompt: availability (`NameError` `NameNotAvailable`), the duration, the
  resolver and the payment token balance (`WalletError` `InsufficientTokenBalance`).
- The token approval goes with the commit. A new approval is the price plus 2%, since the premium and the oracle can
  move it.
- `records` are written on the name's resolver. A resolver ensforge deploys also gets the owner's ETH address, unless
  `addresses` sets one. `primaryName: true` makes the one name the signer's primary name.
- When the signer owns the names, they get its shared PermissionedResolver, the one the ENS app uses for the wallet,
  deployed once and reused. `resolver: "new"` gives each name its own; an address uses that resolver; `null` sets none.
- The value has the registered `names` with their token ids and expiries, what was `paid`, and the `secret`.
- `Registration.commit` sends only the commitment. Register later with the same options, the same signer and the
  returned `secret`. The commitment includes the resolver.
- An interrupted send continues with `Write.resume`, from the progress saved in the client's `storage`. Preparing the
  write again draws a new secret, so resume the saved plan instead.
