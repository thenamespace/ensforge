---
"@ensforge/sdk": minor
---

`Dns.getStatus` now reports what the DNS registrar would refuse.

- `action` is `"unsupported"` when the name's parent is not on the DNS registrar's public suffix list, such as a TLD ENS does not support. Before, it said `"claim"` or `"set-txt-record"` for a name that can never be imported.
- `action` is `"proof-invalid"` when the proof was signed before the proof the name was last imported with. The registrar refuses such a claim (`StaleProof`). Before, it said `"claim"`.
