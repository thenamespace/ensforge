/// <reference types="vite/client" />
import { assert } from "@effect/vitest"
import { type Ensforge, Plan } from "@ensforge/sdk"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import type { Hex } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import { waitForTransactionReceipt } from "viem/actions"

/** What every example exports: its program, run with a client and a name (see `ai-docs/README.md`). */
interface Example {
  readonly program: (ens: Ensforge.Ensforge, name: string) => Promise<unknown>
}

/** How the runner runs one example. */
interface Setup {
  /** The fixture whose name the example gets: `records.v1`, a name with every common record set, by default. */
  readonly fixture?: string
  /** A name to pass instead of a fixture's, such as one nobody registered. */
  readonly name?: string
  /** The account the client signs as: alice, who holds most fixtures, by default. */
  readonly signer?: PrivateKeyAccount
  /** Moves chain time past each wait the example's sends report, such as a commitment's minimum age. */
  readonly passesTime?: true
  /** Infrastructure the chain lane lacks: the example is only type-checked. */
  readonly requires?: "indexer"
}

/** A wait for chain time a plan reached: the seconds, and the transactions that must land before they count. */
interface Wait {
  readonly seconds: bigint
  readonly after: ReadonlyArray<Hex>
}

const examples = import.meta.glob<Example>(["../src/**/[0-9]*.{ts,tsx}", "!../src/**/fixtures/**"], { eager: true })

// By the example's path under `src/`. An example missing here reads `records.v1` and signs as alice.
const setups: Readonly<Record<string, Setup>> = {
  "02_reading/01_records/30_avatar-and-header.ts": { fixture: "records.avatar.erc721-owned" },
  "02_reading/02_primary-names/01_primary-name.ts": { fixture: "primary.addr-reverse" },
  "02_reading/02_primary-names/10_many-addresses.ts": { fixture: "primary.addr-reverse" },
  "02_reading/02_primary-names/11_chains.ts": { fixture: "primary.both" },
  "02_reading/03_names/10_labels.ts": { fixture: "records.v2" },
  "02_reading/04_dns/01_import-status.ts": { fixture: "dns.imported" },
  "02_reading/04_dns/10_gasless.ts": { fixture: "dns.offchain" },
  "02_reading/04_dns/11_diagnose.ts": { fixture: "dns.proof.expired" },
  "03_indexer/01_lists.ts": { requires: "indexer" },
  "03_indexer/10_pages.ts": { requires: "indexer" },
  "03_indexer/20_name-and-history.ts": { requires: "indexer" },
  "03_indexer/30_after-a-write.ts": { requires: "indexer" },
  "04_registration/02_registering/20_commit-then-register.ts": { name: "commit-later.eth", passesTime: true },
  "04_registration/02_registering/30_register-a-name.ts": { name: "ensforge-docs.eth", passesTime: true },
  "05_managing/02_resolvers/30_link-records.ts": { fixture: "records.v2", signer: Accounts.bob },
  "05_managing/02_resolvers/40_switch-resolver.ts": { fixture: "resolver.2020" },
  "05_managing/02_resolvers/50_upgrade-resolver.ts": { fixture: "records.v2", signer: Accounts.bob },
  "05_managing/03_subnames/40_remove-subname.ts": { fixture: "v1.subname" },
  "05_managing/03_subnames/50_update-subname.ts": { fixture: "v1.subname" },
  "05_managing/04_registries/01_describing-a-registry.ts": { fixture: "v2.registry.previous-implementation" },
  "05_managing/04_registries/20_attach-registry.ts": { fixture: "v2.registered" },
  "05_managing/04_registries/30_deploy-registry.ts": { fixture: "v2.registered" },
  "05_managing/04_registries/40_keep-registry-current.ts": { fixture: "v2.registry.previous-implementation" },
  "05_managing/04_registries/50_set-registry-uri.ts": { fixture: "v2.registry.previous-implementation" },
  "05_managing/05_roles-and-permissions/03_reading-roles.ts": { fixture: "records.v2" },
  "05_managing/05_roles-and-permissions/30_grant-roles.ts": { fixture: "v2.registered" },
  "05_managing/05_roles-and-permissions/40_revoke-roles.ts": { fixture: "v2.roles.revocable" },
  // Revoking the name's delegates lists them through the indexer.
  "05_managing/07_transfers/20_hand-over-a-name.ts": { requires: "indexer" },
  // Bob is `records.v1`'s default EVM address, which every L2 without an address of its own falls back to.
  "05_managing/08_primary-names/30_sign-a-claim.ts": { signer: Accounts.bob },
  "06_writes/02_plans/15_writes-that-build-on-each-other.ts": { fixture: "resolver.2020" },
  "07_hca/01_accounts/01_reading.ts": { fixture: "account.hca" },
  "07_hca/01_accounts/10_routing.ts": { fixture: "account.hca" },
  "07_hca/01_accounts/20_upgrades.ts": { fixture: "account.hca" },
  "07_hca/02_executors/01_choosing.ts": { fixture: "account.hca" },
  "07_hca/02_executors/10_deposit.ts": { fixture: "account.hca" },
  "08_migration/01_namewrapper/01_fuses.ts": { fixture: "v1.wrapped.approved" },
  "08_migration/03_ensv1-operations/01_manager-and-ttl.ts": { fixture: "v1.unwrapped.manager" },
  "09_errors/01_handling-errors.ts": { fixture: "resolver.none" },
  "11_contracts/20_roles.ts": { fixture: "v2.registered" }
}

// A plan store that reports each wait for chain time once the steps before it are sent, so the runner moves the
// clock past it instead of the example sleeping through a commitment's minimum age.
const reportingWaits = (waits: Queue.Queue<Wait>): Plan.Storage => {
  const storage = Plan.memoryStorage()
  const reported = new Set<string>()

  return {
    ...storage,
    set: (progress) => {
      const { steps } = progress.plan
      const index = steps.findIndex((step) => step.waitFor !== undefined && progress.submitted[step.id] === undefined)
      const step = steps[index]
      const before = steps.slice(0, index).map((earlier) => progress.submitted[earlier.id])
      const key = `${progress.plan.id}/${step?.id}`

      if (step?.waitFor !== undefined && !reported.has(key) && before.every((hashes) => hashes !== undefined)) {
        reported.add(key)
        Queue.offerUnsafe(waits, { seconds: step.waitFor.seconds, after: before.flat() })
      }

      return storage.set(progress)
    }
  }
}

DevnetTest.layer(Mainnet)("AI docs examples", (it) => {
  it.effect("finds the examples", () => Effect.sync(() => assert.isNotEmpty(Object.keys(examples))))

  // Each example runs on a snapshot that is reverted afterwards, so an example that writes leaves no trace.
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    for (const [file, example] of Object.entries(examples)) {
      const path = file.replace("../src/", "")
      const setup = setups[path] ?? {}

      if (setup.requires !== undefined) {
        it.effect.skip(`runs ${path} (needs an ${setup.requires})`, () => Effect.void)
        continue
      }

      it.effect(`runs ${path}`, () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Mainnet, "l1")
          const name = setup.name ?? (yield* l1.fixtures.byId(setup.fixture ?? "records.v1")).name
          const waits = yield* Queue.unbounded<Wait>()

          // The clock moves only after the transactions before the wait landed: moving it mines a block, and a
          // transaction still pending would land in it and start the wait again.
          const mover = yield* Effect.forkChild(Effect.forever(Effect.gen(function*() {
            const wait = yield* Queue.take(waits)
            yield* Effect.forEach(wait.after, (hash) => l1.use((client) => waitForTransactionReceipt(client, { hash })))
            yield* ChainClock.advance(Mainnet, { seconds: Number(wait.seconds) })
          })))
          const ens = DevnetClient.make(l1, {
            account: setup.signer ?? Accounts.alice,
            ...(setup.passesTime === true ? { storage: reportingWaits(waits) } : {})
          })

          const result = yield* l1.use(() => example.program(ens, name))
          yield* Fiber.interrupt(mover)

          assert.isDefined(result)
        }))
    }
  })
})
