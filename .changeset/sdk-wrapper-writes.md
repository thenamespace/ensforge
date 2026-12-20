---
"@ensforge/sdk": minor
---

`Wrapper` reads a wrapped name and wraps, unwraps and burns fuses in both APIs. The writes return `Write` values and replace 1.2's `wrapper.*` actions and their `…Sync` twins.

- `wrapper.getFuses` is `Wrapper.getFuses(ens, { name })`. It returns `{ owner, fuses, burned, unknownFuses, expiry, chainId }`, or `null` when no NameWrapper holds the name. `unknownFuses` holds burned bits that no fuse names. Linea names are read from Linea Names' NameWrapper.
- `wrapper.wrap` is `Wrapper.wrap({ name, owner?, fuses?, resolver? })`. A `.eth` second-level name wraps in one registrar call. Another name gets a NameWrapper approval step for its registry owner, and its registry operator fails with `AuthorizationError` (`NotApproved`) until the owner approves.
- `wrapper.unwrap` is `Wrapper.unwrap({ name, owner? })`. `owner` defaults to the holder, so an operator unwraps for the holder.
- `wrapper.setFuses` is `Wrapper.setFuses({ name, fuses })`, and `wrapper.setChildFuses` is `Wrapper.setChildFuses({ name, fuses?, expiry? })`. Fuses the NameWrapper would refuse fail before signing with `InputError` (`InvalidFuses`).
- `Wrapper.setChildFuses` caps the expiry at the parent's. An expired subname needs a later expiry with its fuses, else `InputError` (`InvalidExpiry`).
- `wrapper.sync` is `Wrapper.sync({ names })`. It sets the NameWrapper expiry of wrapped `.eth` names through ENSv2's `ETHRenewerV1.syncWrapper`.
- The NameWrapper's `IncorrectTargetOwner` and `IncompatibleParent` reverts decode as `InputError` (`InvalidAddress`) and `NameError` (`UnsupportedProtocol`).
