import * as Effect from "effect/Effect"
import { type Address, createPublicClient, createWalletClient, formatEther, http } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { baseSepolia, sepolia } from "viem/chains"
import type { TestProject } from "vitest/node"

import { accountOf, type Area, budgets, burnerKey } from "./accounts.test-utils.ts"

declare module "vitest" {
  export interface ProvidedContext {
    /** Short and unique per run: every name the lane registers carries it, so runs never collide. */
    readonly ensforgeLiveRun: string
  }
}

const required = ["ENSFORGE_SEPOLIA_RPC_URL", "ENSFORGE_BASE_SEPOLIA_RPC_URL", "ENSFORGE_SEPOLIA_PRIVATE_KEY"]

const chains = [
  { chain: sepolia, url: "ENSFORGE_SEPOLIA_RPC_URL", keys: { signer: "sepolia", second: "second" } },
  { chain: baseSepolia, url: "ENSFORGE_BASE_SEPOLIA_RPC_URL", keys: { signer: "base", second: "secondBase" } }
] as const

interface Funded {
  readonly area: Area
  readonly role: "signer" | "second"
  readonly chain: string
  readonly address: Address
  readonly before: bigint
}

// Tops every area's accounts up to their budget from the burner, one transaction after another from one nonce, and
// returns what each held once funded, so the teardown can print what each area spent.
const fund = Effect.gen(function*() {
  const burner = privateKeyToAccount(burnerKey())
  const funded: Array<Funded> = []

  for (const { chain, url, keys } of chains) {
    const transport = http(process.env[url])
    const client = createPublicClient({ chain, transport })
    const wallet = createWalletClient({ chain, transport, account: burner })

    for (const [area, budget] of Object.entries(budgets) as Array<[Area, Record<string, bigint>]>) {
      for (const role of ["signer", "second"] as const) {
        const target = budget[keys[role]]
        if (target === undefined) continue

        const { address } = accountOf(area, role)
        const balance = yield* Effect.tryPromise(() => client.getBalance({ address }))
        // Half the budget left is enough for a run: topping up on every run would spend gas for nothing.
        if (balance < target / 2n) {
          const hash = yield* Effect.tryPromise(() => wallet.sendTransaction({ to: address, value: target - balance }))
          yield* Effect.tryPromise(() => client.waitForTransactionReceipt({ hash }))
        }

        funded.push({
          area,
          role,
          chain: chain.name,
          address,
          before: yield* Effect.tryPromise(() => client.getBalance({ address }))
        })
      }
    }
  }

  return funded
})

const report = (funded: ReadonlyArray<Funded>) =>
  Effect.forEach(funded, (entry) =>
    Effect.gen(function*() {
      const { chain, url } = chains.find((candidate) => candidate.chain.name === entry.chain)!
      const client = createPublicClient({ chain, transport: http(process.env[url]) })
      const after = yield* Effect.tryPromise(() => client.getBalance({ address: entry.address }))

      return `${entry.area}/${entry.role} on ${entry.chain} (${entry.address}): spent ${
        formatEther(entry.before - after)
      }`
    }))

export default async function setup(project: TestProject) {
  const missing = required.filter((name) => (process.env[name] ?? "") === "")
  if (missing.length > 0) throw new Error(`The live lane needs ${missing.join(", ")} in .env.local`)

  project.provide("ensforgeLiveRun", Date.now().toString(36).slice(-6))
  const funded = await Effect.runPromise(fund)

  return async () => {
    const lines = await Effect.runPromise(report(funded))
    console.log(["Live lane spend:", ...lines].join("\n"))
  }
}
