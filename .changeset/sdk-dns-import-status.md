---
"@ensforge/sdk": minor
---

`Dns.getStatus` now reports what the DNS registrar would refuse.

- `action` is `"unsupported"` when the name's parent is not on the DNS registrar's public suffix list, such as a TLD ENS does not support. Before, it said `"claim"` or `"set-txt-record"` for a name that can never be imported.
- `action` is `"unsupported"` when a domain above the name runs its own ENS integration (`.box`, `.art`): the registrar reverts with `PreconditionNotMet`. A claim the other checks allow is simulated, so `"claim"` means it would succeed now.
- `action` is `"proof-invalid"` when the registrar holds a newer proof for one of the proof's record sets. The registrar refuses such a claim (`StaleProof`). Before, it said `"claim"`.
- `DnsError` has a new reason, `TldNotManaged` (`TLD_NOT_MANAGED`), for a name under a TLD with its own integration.
