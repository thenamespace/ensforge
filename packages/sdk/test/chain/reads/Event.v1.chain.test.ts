import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Ensforge, Event } from "@ensforge/sdk/effect"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, http, labelhash, zeroHash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { V1Live } from "../../devnet/index.ts"

// Before the ENSv2 launch, a name's history is its ENSv1 registrar's and controllers' events. The devnet's cached
// state keeps no logs of the setup, so the test writes the history it reads.
DevnetTest.layer(V1Live)("Event reads before the ENSv2 launch", (it) => {
  it.layer(DevnetTest.isolated(V1Live), { buildPerTest: true })((it) => {
    it.effect("reads an ENSv1 name's registration, renewal and transfer history in chain order", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(V1Live, "l1")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          publicRpc: false
        })
        const { alice, bob } = accounts
        const controller = l1.ensV1.ethRegistrarController.address
        const label = "history-v1"
        const name = `${label}.eth`
        const duration = 31_536_000n
        const registration = {
          label,
          owner: alice.address,
          duration,
          secret: zeroHash,
          resolver: l1.ensV1.publicResolver.address,
          data: [],
          reverseRecord: 0,
          referrer: zeroHash
        }
        const read = <const F extends "makeCommitment" | "rentPrice">(
          functionName: F,
          args: F extends "makeCommitment" ? readonly [typeof registration] : readonly [string, bigint]
        ) =>
          l1.use((client) =>
            client.readContract(
              { address: controller, abi: Abis.v1.ethRegistrarController, functionName, args } as never
            )
          )
        const send = (data: `0x${string}`, value?: bigint) => l1.send({ account: alice, to: controller, data, value })
        const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n

        const commitment = (yield* read("makeCommitment", [registration])) as `0x${string}`
        yield* send(
          encodeFunctionData({ abi: Abis.v1.ethRegistrarController, functionName: "commit", args: [commitment] })
        )
        yield* ChainClock.advance(V1Live, { seconds: 61 })
        const price = (yield* read("rentPrice", [label, duration])) as { base: bigint; premium: bigint }
        // The price moves with the clock: twice the quote covers it, and the controller refunds the rest.
        const value = (price.base + price.premium) * 2n
        yield* send(
          encodeFunctionData({ abi: Abis.v1.ethRegistrarController, functionName: "register", args: [registration] }),
          value
        )
        yield* send(
          encodeFunctionData({
            abi: Abis.v1.ethRegistrarController,
            functionName: "renew",
            args: [label, duration, zeroHash]
          }),
          value
        )
        yield* l1.send({
          account: alice,
          to: l1.ensV1.baseRegistrar.address,
          data: encodeFunctionData({
            abi: Abis.v1.baseRegistrar,
            functionName: "transferFrom",
            args: [alice.address, bob.address, BigInt(labelhash(label))]
          })
        })

        const [lifecycle, transfers] = yield* Effect.all([
          Event.get({ name, fromBlock, types: ["registration", "renewal"] }),
          Event.get({ name, fromBlock, types: ["transfer"] })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          lifecycle.map((event) => [event.action, event.event, getAddress(event.contract), event.protocol, event.name]),
          [
            ["registration_granted", "NameRegistered", l1.ensV1.baseRegistrar.address, "v1", name],
            ["registration_granted", "NameRegistered", controller, "v1", name],
            ["registration_renewed", "NameRenewed", l1.ensV1.baseRegistrar.address, "v1", name],
            ["registration_renewed", "NameRenewed", controller, "v1", name]
          ]
        )
        const handover = transfers.at(-1)
        assert.deepStrictEqual(
          [handover?.event, handover?.args["from"], handover?.args["to"]],
          ["Transfer", alice.address, bob.address]
        )
        assert.strictEqual(getAddress(handover?.contract ?? controller), l1.ensV1.baseRegistrar.address)
      }))
  })
})
