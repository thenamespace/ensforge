import type { Ensforge } from "@ensforge/sdk"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"

/**
 * A Promise client on the Mainnet devnet's L1 that never falls back to a public RPC, as `EnsforgeProvider` takes one.
 * `options` adds to it, such as a signer.
 *
 * @internal
 */
export const mainnetClient = (options?: Partial<Ensforge.Ensforge.Options>) =>
  Effect.map(Devnet.chain(Mainnet, "l1"), (l1) => ({ l1, client: DevnetClient.make(l1, options) }))
