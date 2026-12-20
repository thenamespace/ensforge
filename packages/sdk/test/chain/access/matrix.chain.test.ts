import { assert } from "@effect/vitest"
import type { Write as Writes } from "@ensforge/sdk"
import { Name, Permission, Records, Resolver, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, getAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

// One operation, as `Permission.check` names it and as the write that performs it.
interface Probe {
  readonly label: string
  readonly operation: Permission.Operation
  readonly write: (name: string) => Writes.Write.Any
}

const recipient = accounts.user2.address

const probes = {
  setResolver: {
    label: "setResolver",
    operation: "setResolver",
    write: (name) => Resolver.set({ name, resolver: null })
  },
  setTtl: { label: "setTtl", operation: "setTtl", write: (name) => Name.setTtl({ name, ttl: 600n }) },
  transfer: { label: "transfer", operation: "transfer", write: (name) => Name.transfer({ name, to: recipient }) },
  setManager: {
    label: "setManager",
    operation: "setManager",
    write: (name) => Name.setManager({ name, manager: recipient })
  },
  reclaim: { label: "reclaim", operation: "reclaim", write: (name) => Name.reclaim({ name }) },
  url: {
    label: "text url",
    operation: { record: "text", key: "url" },
    write: (name) => Records.set({ name, texts: { url: "https://matrix.example" } })
  },
  description: {
    label: "text description",
    operation: { record: "text", key: "description" },
    write: (name) => Records.set({ name, texts: { description: "matrix" } })
  },
  eth: {
    label: "address eth",
    operation: { record: "address", coin: "eth" },
    write: (name) => Records.set({ name, addresses: { eth: recipient } })
  },
  nameRecord: {
    label: "name record",
    operation: { record: "name" },
    write: (name) => Records.set({ name, nameRecord: "matrix.eth" })
  }
} satisfies Record<string, Probe>

const v1Name = [probes.setResolver, probes.setTtl, probes.transfer, probes.setManager, probes.reclaim, probes.url]
const wrappedName = [probes.setResolver, probes.setTtl, probes.transfer, probes.url]
const v2Name = [probes.setResolver, probes.transfer, probes.url]

// Contract accounts: alice's HCA (M:D9) and the Ownable mock (M:D10).
type Who = "hca" | "contract"

interface Row {
  readonly fixture: string
  /** Prepares the plans every account's simulation runs: the account fixtures set up as the name's owner. */
  readonly planner: PrivateKeyAccount
  readonly accounts: ReadonlyArray<readonly [label: string, account: PrivateKeyAccount | Who]>
  readonly probes: ReadonlyArray<Probe>
  readonly cases: ReadonlyArray<string>
  /** No account may make these changes: the chain refuses every one. */
  readonly closed?: true
}

const rows: ReadonlyArray<Row> = [
  {
    fixture: "v1.unwrapped",
    planner: accounts.alice,
    accounts: [
      ["owner", accounts.alice],
      ["operator", accounts.operator],
      ["resolver delegate", accounts.approved],
      ["unrelated", accounts.user],
      ["HCA", "hca"],
      ["contract", "contract"]
    ],
    probes: v1Name,
    cases: ["M:D1", "M:D4", "M:D6", "M:D9", "M:D10", "M:D11", "A02"]
  },
  {
    fixture: "account.hca.manager",
    planner: accounts.alice,
    accounts: [["HCA manager", "hca"], ["registrant", accounts.alice], ["unrelated", accounts.user]],
    probes: v1Name,
    cases: ["M:D9"]
  },
  {
    fixture: "account.contract.manager",
    planner: accounts.alice,
    accounts: [["contract manager", "contract"], ["registrant", accounts.alice], ["unrelated", accounts.user]],
    probes: v1Name,
    cases: ["M:D10"]
  },
  {
    fixture: "v1.unwrapped.manager",
    planner: accounts.bob,
    accounts: [["registrant", accounts.alice], ["manager", accounts.bob], ["unrelated", accounts.user]],
    probes: v1Name,
    cases: ["M:D2", "M:D3", "M:A3"]
  },
  {
    fixture: "v1.wrapped",
    planner: accounts.alice,
    accounts: [["owner", accounts.alice], ["registry operator", accounts.operator], ["unrelated", accounts.user]],
    probes: wrappedName,
    cases: ["M:D1", "R27"]
  },
  {
    fixture: "v1.wrapped.approved",
    planner: accounts.alice,
    accounts: [["owner", accounts.alice], ["token-approved", accounts.approved]],
    probes: wrappedName,
    cases: ["M:D5", "W12"]
  },
  {
    fixture: "v1.wrapped.sub",
    planner: accounts.bob,
    accounts: [["owner", accounts.bob], ["parent owner", accounts.alice]],
    probes: wrappedName,
    cases: ["M:D8"]
  },
  {
    fixture: "v1.wrapped.sub.emancipated",
    planner: accounts.bob,
    accounts: [["owner", accounts.bob], ["parent owner", accounts.alice]],
    probes: wrappedName,
    cases: ["M:D8", "A07"]
  },
  {
    fixture: "v2.registered",
    planner: accounts.alice,
    accounts: [["owner", accounts.alice], ["unrelated", accounts.user], ["HCA", "hca"]],
    probes: v2Name,
    cases: ["M:D1", "M:D9", "M:D11"]
  },
  {
    fixture: "v2.roles",
    planner: accounts.alice,
    accounts: [["owner", accounts.alice], ["setResolver holder", accounts.carol], ["unrelated", accounts.user]],
    probes: v2Name,
    cases: ["M:D7"]
  },
  {
    fixture: "v2.operator",
    planner: accounts.carol,
    accounts: [["owner", accounts.carol], ["operator", accounts.operator], ["unrelated", accounts.user]],
    probes: v2Name,
    cases: ["M:D4"]
  },
  {
    fixture: "records.v2",
    planner: accounts.bob,
    accounts: [["owner", accounts.bob], ["unrelated", accounts.user]],
    probes: [probes.url, probes.eth],
    cases: ["M:B5", "M:D11"]
  },
  {
    fixture: "records.v2.partial-roles",
    planner: accounts.bob,
    accounts: [["url role holder", accounts.carol], ["unrelated", accounts.user]],
    probes: [probes.url, probes.description, probes.eth],
    cases: ["M:B6", "M:D7"]
  },
  {
    fixture: "resolver.frozen-2019",
    planner: accounts.alice,
    closed: true,
    accounts: [["owner", accounts.alice], ["unrelated", accounts.user]],
    probes: [probes.url],
    cases: ["R12"]
  },
  {
    fixture: "resolver.2020",
    planner: accounts.alice,
    accounts: [["owner", accounts.alice], ["unrelated", accounts.user]],
    probes: [probes.url],
    cases: ["R12"]
  },
  {
    fixture: "primary.addr-reverse",
    planner: accounts.alice,
    accounts: [["address", accounts.alice], ["unrelated", accounts.user]],
    probes: [probes.nameRecord],
    cases: ["M:C3"]
  }
]

// What a refusal says, for comparing the write's error with the check's.
const reasonOf = (error: unknown): string => {
  const { _tag, reason } = error as { readonly _tag: string; readonly reason?: unknown }

  return _tag === "AuthorizationError"
    ? JSON.stringify(reason, (_, value) => typeof value === "bigint" ? String(value) : value)
    : _tag
}

DevnetTest.layer(Mainnet)("Permission.check against simulation on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    for (const row of rows) {
      it.effect(
        `${row.fixture}: check allows exactly what simulation accepts`,
        () =>
          Effect.gen(function*() {
            const { l1, layer } = yield* signerOn(row.planner)
            const { name } = yield* l1.fixtures.byId(row.fixture)
            const hca = yield* l1.fixtures.byId("account.hca")
            const contract = yield* l1.fixtures.byId("primary.contract")
            const who = {
              hca: getAddress(String(hca.facts["hca"])),
              contract: getAddress(String(contract.facts["address"]))
            }
            const reverse = row.fixture.startsWith("primary.")
              ? `${row.planner.address.slice(2).toLowerCase()}.addr.reverse`
              : name

            const mismatches: Array<string> = []
            const answers = new Set<boolean>()
            yield* Effect.gen(function*() {
              for (const probe of row.probes) {
                const write = probe.write(reverse)
                const planned = yield* Effect.result(Write.prepare(write))
                for (const [label, account] of row.accounts) {
                  const address: Address = typeof account === "string" ? who[account] : account.address
                  const check = yield* Permission.check({ name: reverse, operation: probe.operation, account: address })
                  if (check.allowed === null) {
                    mismatches.push(`${probe.label} as ${label}: unknown`)
                    continue
                  }

                  // The account's own plan; when the engine refused to plan it, the planner's, so the chain decides.
                  const own = yield* Effect.result(Write.prepare(write, { account: address }))
                  const refused = Result.isFailure(own) &&
                    (own.failure as { _tag: string })._tag === "AuthorizationError"
                  const plan = refused ? planned : own
                  const accepted = Result.isSuccess(plan) &&
                    (yield* Write.simulate(plan.success, { account: address })).ok
                  answers.add(accepted)
                  if (accepted !== check.allowed) {
                    mismatches.push(`${probe.label} as ${label}: check ${check.allowed}, simulation ${accepted}`)
                  }

                  // D10.4: a write the check refuses fails before signing with the check's reason.
                  const refusal = Result.isFailure(own) ? reasonOf(own.failure) : "planned"
                  if (check.allowed === false && check.error !== null && refusal !== reasonOf(check.error)) {
                    mismatches.push(`${probe.label} as ${label}: write ${refusal}, check ${reasonOf(check.error)}`)
                  }
                  if (check.allowed === true && refused) mismatches.push(`${probe.label} as ${label}: write ${refusal}`)
                }
              }
            }).pipe(Effect.provide(layer))

            assert.deepStrictEqual(mismatches, [], mismatches.join("; "))
            // Every row has an account the chain accepts and one it refuses, so the comparison is never vacuous.
            assert.deepStrictEqual([...answers].sort(), row.closed ? [false] : [false, true])
          }),
        { meta: { cases: [...row.cases] }, timeout: 60_000 }
      )
    }
  })
})
