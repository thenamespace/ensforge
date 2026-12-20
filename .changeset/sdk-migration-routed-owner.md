---
"@ensforge/sdk": patch
---

A migration sent through `Hca.route()` gives a name in grace to the signer. Before, it named the HCA as the new owner, which refuses ERC-1155 tokens, and the transfer reverted with `NoNFTAllowed`. The `recipient-cannot-receive` check now probes each name's actual new owner.
