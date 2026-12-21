## Registering names

The `Registration` module prices, registers and renews `.eth` second-level names. Every new name is registered on
ENSv2, and a name still on ENSv1 renews through ENSv1's renewer, so callers never pick a version. Payment is in an
ERC-20 token, USDC by default; the registrar takes no ETH. Each topic below has its own guide.
