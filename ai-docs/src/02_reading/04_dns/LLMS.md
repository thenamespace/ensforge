# Reading DNS names

DNS names, such as `example.com`, work in ENS in two ways. Reads such as `Records.get` and `Name.get` handle both, so
the caller passes the DNS name like any other.

- An imported name has an owner in the ENSv1 registry. The DNS registrar gives it to the address in the name's
  `_ens` TXT record (`a=0x…`), with a DNSSEC proof of that record. `Dns.getStatus` says whether a name is imported
  and what to do next (`action`). `Dns.claim` imports it. Claiming a name the sender already owns keeps its resolver.
- A gasless name is not imported. An `ENS1 <resolver> [context]` TXT record on the name names its resolver
  (ENSIP-17). `Dns.getOffchainResolver` reads that record.
- `Dns.diagnose` explains, zone by zone, why the DNSSEC oracle refuses a proof.
- `Dns.getRecords` reads the DNS record sets a resolver stores for any ENS name.

DNSSEC proofs come from ENSIP-17 gateways. Only `Dns.getStatus` and `Dns.claim` verify them on-chain. A name outside
DNS, such as a `.eth` name, fails with `InputError` (`InvalidName`).

## Checking whether a DNS name is imported

Read whether a DNS name has an owner in ENS and what it needs next. Use it
to guide a user through importing their domain.

```ts
import { Dns, type Ensforge } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Fetches the DNSSEC proof of the `_ens` TXT record from a gateway and
  // verifies it against ENS's DNSSEC oracle.
  const status = await Dns.getStatus(ens, { name })

  switch (status.action) {
    case "none":
      // Imported, and owned by the address in the TXT record.
      return { step: "done", owner: status.owner } as const
    case "set-txt-record":
      // The DNS zone needs a TXT record `_ens.<name>` with `a=<address>`.
      return { step: `Add a TXT record _ens.${status.name} with the value a=<your address>` } as const
    case "claim":
      // The proof verifies: `Dns.claim` imports the name, or moves it to the
      // address the TXT record names now.
      return { step: "claim", dnsOwner: status.dnsOwner } as const
    case "proof-invalid":
      // `Dns.diagnose` says which DNSSEC record set the oracle refuses.
      return { step: "fix DNSSEC" } as const
    case "unsupported":
      // ENS imports no names under this parent.
      return { step: "unsupported" } as const
  }
}
```

## More examples

- **[Reading a gasless DNS name](./10_gasless.ts)**:
  A gasless DNS name names its resolver in an `ENS1` TXT record instead of
  being imported. Read it like any other name; read the TXT record only to
  show how the name is set up.
- **[Explaining a failed DNS import](./11_diagnose.ts)**:
  When `Dns.getStatus` answers `proof-invalid`, show which DNSSEC record set
  ENS's oracle refuses, and why.
