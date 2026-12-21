/**
 * @title Making a client from a wagmi config
 *
 * Make the client from the app's wagmi config. Reads use wagmi's clients, and
 * writes use whichever wallet wagmi has connected when they run.
 */
import { fromConfig } from "@ensforge/sdk/Wagmi"
import { http } from "viem"
import { mainnet } from "viem/chains"
import { createConfig } from "wagmi"

export const program = async () => {
  // The app's existing config, as RainbowKit, ConnectKit or Reown AppKit make
  // it. `fromConfig` needs wagmi 3; with wagmi 2, pass its viem clients to
  // `Ensforge.fromViem`.
  const config = createConfig({
    chains: [mainnet],
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) }
  })

  // `@ensforge/sdk/Wagmi` is its own entry point, so apps without wagmi never
  // load it. The ENS chain is mainnet when the config has it; pass `chainId`
  // to choose another.
  const ens = fromConfig(config)

  // The wallet is looked up on every write, so account and connector changes
  // are followed. With no wallet connected, writes fail with `WalletError`
  // (`WalletNotConfigured`).
  return { chain: ens.chain.id, account: ens.account ?? null }
}
