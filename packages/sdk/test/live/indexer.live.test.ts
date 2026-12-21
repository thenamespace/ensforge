import { assert, layer } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { Indexer, Name, Records, Subname, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("indexer")
const ethRegistry = Deployments.sepolia.v2.contracts.ethRegistry

layer(liveClient("indexer"), { excludeTestServices: true })("Indexer on Sepolia", (it) => {
  const parentLabel = label("indexer", "indexed")
  const name = `${parentLabel}.eth`
  const subname = `sub.${name}`

  it.effect("serves a name, its records, primary name and subname once it has indexed their block", () =>
    Effect.gen(function*() {
      const status = yield* Indexer.getStatus()
      yield* register("indexer", {
        names: name,
        records: { texts: { url: "https://indexed.live" } },
        primaryName: true
      })
      // Creating a subname counts the parent's subnames through the indexer before it signs.
      const { receipts } = yield* Write.send(Subname.create({ name: subname, resolver: null }))
      const waited = yield* Indexer.waitForBlock({ blockNumber: receipts.at(-1)!.blockNumber })

      const chain = yield* Name.get({ name })
      const indexed = yield* Indexer.getName({ name })
      const records = yield* Indexer.getRecords({ name })
      const primary = yield* Indexer.getPrimaryName({ address: signer.address })
      const subnames = yield* Indexer.getSubnames({ name })

      assert.isNotNull(status.chains[11155111]?.indexed ?? null)
      assert.isTrue(waited.indexed! >= receipts.at(-1)!.blockNumber)
      assert.deepInclude(indexed, {
        name,
        status: "active",
        owner: chain.owner,
        expiresAt: chain.expiry,
        tokenId: chain.tokenId
      })
      assert.strictEqual(indexed?.resolver?.address, chain.resolver)
      assert.strictEqual(records?.texts["url"], yield* Records.getText({ name, key: "url" }))
      assert.strictEqual(primary.name, name)
      assert.deepStrictEqual(subnames.items.map((item) => item.name), [subname])
    }))

  it.effect("serves the name's resolver, its links and roles, and the resolvers the signer holds roles on", () =>
    Effect.gen(function*() {
      const { resolver } = yield* Name.get({ name })
      const address = resolver!

      const indexed = yield* Indexer.getResolver({ address })
      const links = yield* Indexer.getResolverLinks({ address })
      const roles = yield* Indexer.getResolverRoles({ address })
      const held = yield* Indexer.getResolvers({ roleHolder: signer.address })

      assert.isTrue(indexed?.names.includes(name))
      assert.isTrue(links.items.some((link) => link.name === name))
      assert.isTrue(roles.items.some((role) => role.address === signer.address))
      assert.isTrue(held.items.some((held) => held.address === address))
    }))

  it.effect("serves the .eth registry, the name's own registry and its labels, and the name's permissions", () =>
    Effect.gen(function*() {
      const { subregistry } = yield* Name.get({ name })

      const eth = yield* Indexer.getRegistry({ address: ethRegistry })
      const own = yield* Indexer.getRegistry({ address: subregistry! })
      const labels = yield* Indexer.getRegistryLabels({ address: subregistry! })
      const permissions = yield* Indexer.getPermissions({ name })

      assert.strictEqual(eth?.name, "eth")
      assert.strictEqual(own?.name, name)
      assert.deepStrictEqual(labels.items.map((item) => item.name), [subname])
      assert.isTrue(permissions.items.some((row) => row.address === signer.address && row.powers.length > 0))
    }))

  it.effect("lists the signer's names, the names expiring with it, and its events and history", () =>
    Effect.gen(function*() {
      const { expiry } = yield* Name.get({ name })

      const owned = yield* Indexer.getNamesForAddress({ address: signer.address, search: parentLabel })
      const expiring = yield* Indexer.getNamesByExpiry({ expiresAfter: expiry! - 1n, expiresBefore: expiry! + 1n })
      const events = yield* Indexer.getEvents({ name })
      const history = yield* Indexer.getHistory({ name })

      assert.isTrue(owned.items.some((item) => item.name === name && item.isPrimary))
      assert.isTrue(expiring.items.some((item) => item.name === name))
      assert.isTrue(events.items.some((event) => event.type === "registration"))
      assert.isTrue(history.items.some((event) => event.type === "record"))
    }))

  it.effect("finds the name by lookup and search, and describes the ens namespace", () =>
    Effect.gen(function*() {
      const lookup = yield* Indexer.lookup({ inputs: [name, signer.address] })
      const search = yield* Indexer.search({ query: parentLabel })
      const namespace = yield* Indexer.getNamespace()

      assert.deepStrictEqual(lookup.results.map((result) => result.name?.name), [name, name])
      assert.isTrue(search.items.some((item) => item.name === name))
      assert.isTrue(namespace?.networks.some((network) => network.chainId === 11155111))
    }))

  it.effect("pages through the signer's names one at a time", () =>
    Effect.gen(function*() {
      // The signer holds the name and its subname, so there are at least two pages.
      const pages = yield* Indexer.paginate(Indexer.getNamesForAddress, { address: signer.address, limit: 1 }).pipe(
        Stream.take(2),
        Stream.runCollect
      )
      const names = pages.flatMap((page) => page.items.map((item) => item.name))

      assert.deepStrictEqual(pages.map((page) => page.items.length), [1, 1])
      assert.isTrue(pages[0]!.hasMore)
      assert.notStrictEqual(names[0], names[1])
    }))
})
