---
"@ensforge/sdk": minor
---

`Write.send` rejects a plan with an ERC-7884 off-chain step when the signer is a Safe or another contract account, with the new `WalletError` `OffchainSignerUnsupported` (code `OFFCHAIN_SIGNER_UNSUPPORTED`). ERC-7884 gateways recover the signer of the EIP-712 message with `ecrecover` and do not check ERC-1271 signatures, so a contract account's signature is always refused. The send fails before anything is signed or sent. EIP-7702 accounts still sign off-chain steps.
