import type * as HcaExecutor from "../../../HcaExecutor.ts"
import { members, type Options } from "./bundler.ts"
import { make } from "./make.ts"

/**
 * What `pimlico` takes.
 *
 * @internal
 */
export interface PimlicoOptions {
  readonly apiKey: string
  readonly sponsor?: boolean | undefined
  readonly sponsorshipPolicyId?: string | undefined
}

/**
 * The `bundler` options Pimlico's hosted bundler and paymaster take on `chainId`.
 *
 * @internal
 */
export const bundlerOptions = (options: PimlicoOptions, chainId: number): Options => {
  const url = `https://api.pimlico.io/v2/${chainId}/rpc?apikey=${encodeURIComponent(options.apiKey)}`

  return {
    id: "pimlico",
    url,
    gasPrice: "pimlico",
    ...(options.sponsor === true ? { paymaster: url } : {}),
    ...(options.sponsorshipPolicyId === undefined
      ? {}
      : { paymasterContext: { sponsorshipPolicyId: options.sponsorshipPolicyId } })
  }
}

/**
 * `bundler` on Pimlico's endpoint of the write's chain, one per chain.
 *
 * @internal
 */
export const pimlico = (options: PimlicoOptions): HcaExecutor.HcaExecutor<never> => {
  const byChain = new Map<number, ReturnType<typeof members>>()
  const on = (chainId: number) => {
    const known = byChain.get(chainId)
    if (known !== undefined) return known

    const made = members(bundlerOptions(options, chainId))
    byChain.set(chainId, made)

    return made
  }

  const executor = make({
    id: "pimlico",
    capabilities: { sessions: false, sponsorship: options.sponsor === true, deploys: true },
    send: (request, context, ens) => on(context.chainId).send(request, context, ens),
    status: (reference, context) => on(context.chainId).status(reference, context)
  })

  // The bundler's failures, as `bundler`'s.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return executor as HcaExecutor.HcaExecutor<never>
}
