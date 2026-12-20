import { Devnet } from "devnet/effect"

import { Mainnet } from "../devnet/index.ts"

/**
 * `Mainnet` answering as Ethereum mainnet (chain id 1), for bigname: it indexes only the chains it knows, and checks
 * each RPC's chain id. Its cached layers keep every block and receipt (`cache: { kind: "full" }`), so bigname indexes
 * the events the setup emitted.
 *
 * @internal
 */
export class Indexed extends Devnet.define({
  id: "ens-indexed",
  chains: { l1: { ...Mainnet.chains.l1, chainId: 1 } },
  modules: Mainnet.modules,
  cache: { kind: "full" }
}) {}
