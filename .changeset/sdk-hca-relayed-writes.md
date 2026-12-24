---
"@ensforge/sdk": patch
---

Fix writes that a bundler, Pimlico or Rhinestone sends for an HCA:

- Paying with DAI works on mainnet. DAI has no EIP-2612 `permit`, so the owner transfers the shortfall to the HCA first.
- `Write.simulate` reports calls that revert when the HCA is not deployed yet. They always passed before. The first step's calls now start with the HCA's deployment.
- `HcaSession.authorize` fails with `InvalidArgument` when `validUntil` is not a whole number, instead of throwing a `RangeError`.
- A Rhinestone quote with an unreadable amount no longer throws a `SyntaxError`.
