# Transferring names

`Name.transfer` sends a name to an address, or to the ETH address of another name. ensforge picks the call: the
NameWrapper token of a wrapped name, the registrar token of a `.eth` second-level name, the registry record of an
ENSv1 subname, the registry token on ENSv2, or the name's token on its L2.

- `setEthAddress: true` writes the recipient as the name's ETH address first, while the sender still controls the
  records. When the sender cannot, the plan warns `ETH_ADDRESS_NOT_SET` and the transfer goes ahead.
- On an unwrapped `.eth` name, `role: "owner"` (the default) moves the registrar token and the manager;
  `role: "registrant"` moves the token only.
- On ENSv2, `unsafe: "auto"` (the default) sends `unsafeTransfer` when the registry does not allow a safe transfer,
  with `TRANSFER_UNSAFE`. `unsafe: false` refuses instead.
- On ENSv2, `delegates: "revoke"` revokes the roles other accounts hold first. It needs an indexer: otherwise
  `ConfigError` (`IndexerNotConfigured`). `records: "handover"` gives the sender's roles on the name's
  PermissionedResolver to the recipient, only for a resolver that serves this name alone.
- A recipient that is the zero address or the current holder, or a name without an ETH address, fails with
  `InputError`.

- **[Handing over a name completely](./20_hand-over-a-name.ts)**:
  Transfer an ENSv2 name with everything the sender controls around it: the
  roles other accounts hold on it are revoked, and the sender's roles on the
  name's resolver go to the recipient.
- **[Transferring a name](./30_transfer-a-name.ts)**:
  Send a name to another account, or to the account another name points at.
  ensforge picks the call for the name: the registrar or NameWrapper token on
  ENSv1, the registry token on ENSv2, or the name's L2.
