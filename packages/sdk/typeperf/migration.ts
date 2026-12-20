// A migration with every option.
import { Ensforge, Migration, Write } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

export const migrated = await Write.send(
  ens,
  Migration.migrate({
    names: ["parent.eth", "child.parent.eth"],
    resolver: "new",
    owner: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5",
    allowIncompleteRecords: true,
    allowEmptyResolver: false,
    allowLeavingSubnames: true,
    preserveManager: true,
    migrateParents: true,
    resume: false,
    renew: { duration: 31_536_000n }
  })
)
