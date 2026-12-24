## Managing names

Every change to a name is a write: a value you send with `Write.send(ens, write)`, prepare with `Write.prepare`, or
send together with other writes as one plan. Making a write reads nothing and never fails. When it is prepared or
sent, ensforge reads the name, picks the contracts for wherever it lives (ENSv1, the NameWrapper, ENSv2 or an L2
namespace), and refuses before the wallet prompt when the signer may not make the change, with the
`AuthorizationError` the contract would revert with. Writes sent together are planned in order, each as if the ones
before it had landed. Each topic below has its own guide.
