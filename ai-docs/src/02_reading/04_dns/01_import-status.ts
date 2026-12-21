/**
 * @title Checking whether a DNS name is imported
 *
 * Read whether a DNS name has an owner in ENS and what it needs next. Use it
 * to guide a user through importing their domain.
 */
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
