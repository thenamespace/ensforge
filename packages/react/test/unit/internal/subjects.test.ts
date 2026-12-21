import { assert, describe, it } from "@effect/vitest"
import { AgentRegistrationReads, Read } from "@ensforge/react"
import { subjectsOf } from "@ensforge/react/internal/subjects"
import { Ensforge } from "@ensforge/sdk"
import * as Effect from "effect/Effect"
import { mainnet } from "viem/chains"

const alice = "0x00000000000000000000000000000000000A11CE"
const bob = "0x0000000000000000000000000000000000000B0B"

const client = Ensforge.make({ chain: mainnet })
const chainRead = Read.make({ key: "Records.getText", run: (_: unknown) => Effect.succeed(null) })
const indexerRead = Read.make({ key: "Indexer.getSubnames", run: (_: unknown) => Effect.succeed(null) })

describe("subjectsOf", () => {
  it.each(
    [
      [{ name: "Nick.eth" }, undefined, ["nick.eth"], []],
      [{ names: ["a.eth", "A.eth", "b.eth"] }, undefined, ["a.eth", "b.eth"], []],
      [{ parent: "ens.eth", owner: alice }, undefined, ["ens.eth"], [alice.toLowerCase()]],
      [{ address: alice, account: { address: bob } }, undefined, [], [alice.toLowerCase(), bob.toLowerCase()]],
      [{ name: "a..eth", key: "url" }, undefined, [], []],
      [undefined, undefined, [], []],
      // A primary name, a name's owner, an account's names: what a value mentions counts too.
      [{ address: alice }, "Alice.eth", ["alice.eth"], [alice.toLowerCase()]],
      [{ addresses: [alice, bob] }, ["a.eth", null], ["a.eth"], [alice.toLowerCase(), bob.toLowerCase()]],
      [{ name: "a.eth" }, { owner: bob }, ["a.eth"], [bob.toLowerCase()]],
      [{ address: alice }, { items: [{ name: "b.eth" }, { name: "c.eth" }] }, ["b.eth", "c.eth"], [alice.toLowerCase()]]
    ] as const
  )("reads %j with value %j", (options, value, names, addresses) => {
    assert.deepStrictEqual(subjectsOf(client, chainRead, options, value), {
      names,
      addresses,
      chainId: mainnet.id,
      indexer: false
    })
  })

  it("tells indexer reads by their key", () => {
    assert.isTrue(subjectsOf(client, indexerRead, { name: "ens.eth" }).indexer)
    // The indexer lists the agent keys whose values it reads on chain.
    assert.isTrue(subjectsOf(client, AgentRegistrationReads.get, { name: "ens.eth" }).indexer)
  })
})
