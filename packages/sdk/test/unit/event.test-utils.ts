import { Ensforge } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import { custom } from "viem"
import { mainnet } from "viem/chains"

/**
 * A client on a transport that answers each JSON-RPC request with `answer`, recording the methods it was asked, and
 * the same client as a layer. viem's retries are off, so a failure is seen once.
 *
 * @internal
 */
export const scriptedClient = (answer: (method: string) => unknown) => {
  const requests: Array<string> = []
  const options = {
    chain: mainnet,
    transports: {
      [mainnet.id]: custom({
        request: ({ method }: { readonly method: string }) => {
          requests.push(method)

          return Promise.resolve().then(() => answer(method))
        }
      }, { retryCount: 0 })
    },
    publicRpc: false
  } as const

  return { requests, ens: Ensforge.make(options), layer: Effects.Ensforge.layer(options) }
}
