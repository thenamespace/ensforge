// An HCA: its account, and a migration routed through it.
import { Ensforge, Hca, Migration, Write } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

export const account = await Hca.get(ens)
export const migrated = await Write.send(ens, Migration.migrate({ names: ["alice.eth"] }), { via: Hca.route() })
