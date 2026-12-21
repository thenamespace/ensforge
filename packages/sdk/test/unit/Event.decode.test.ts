import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Ensforge, Event } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import {
  type AbiEvent,
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  type Hex,
  labelhash,
  type Log,
  namehash,
  numberToHex,
  type TransactionReceipt
} from "viem"
import { mainnet } from "viem/chains"
import { packetToBytes } from "viem/ens"

const ens = Ensforge.make({ chain: mainnet })
const v1 = Deployments.mainnet.v1.contracts
const v2 = Deployments.mainnet.v2
const alice: Address = "0x00000000000000000000000000000000000a11ce"
const stranger: Address = "0x000000000000000000000000000000000000beef"
const node = namehash("nick.eth")

// An event of the shared ABI, by name and, for overloaded events, its parameter names.
const eventOf = (name: string, inputs?: ReadonlyArray<string>): AbiEvent => {
  const found = (Abis.shared.events as ReadonlyArray<AbiEvent>).find((item) =>
    item.name === name && (inputs === undefined || item.inputs.map((input) => input.name).join() === inputs.join())
  )
  if (found === undefined) throw new Error(`no event ${name}(${inputs?.join()})`)

  return found
}

let logIndex = 0
const logOf = (address: Address, event: AbiEvent, args: Record<string, unknown>): Log => {
  const nonIndexed = event.inputs.filter((input) => input.indexed !== true)

  return {
    address,
    topics: encodeEventTopics({ abi: [event], args } as never) as [Hex, ...Array<Hex>],
    data: encodeAbiParameters(nonIndexed, nonIndexed.map((input) => args[input.name ?? ""])),
    blockNumber: BigInt(100),
    blockHash: numberToHex(1, { size: 32 }),
    transactionHash: numberToHex(2, { size: 32 }),
    transactionIndex: 0,
    logIndex: logIndex++,
    removed: false
  }
}

const dns = (name: string): Hex => `0x${Buffer.from(packetToBytes(name)).toString("hex")}`

describe("Event.decode", () => {
  it("classifies ENSv1 events by their emitter and arguments", () => {
    const cases: ReadonlyArray<readonly [Log, Event.Type, Event.Action, string | null]> = [
      [
        logOf(v1.registry, eventOf("NewOwner"), { node, label: labelhash("sub"), owner: alice }),
        "authority",
        "authority_changed",
        null
      ],
      [
        logOf(v1.registry, eventOf("Transfer", ["node", "owner"]), { node, owner: alice }),
        "authority",
        "authority_changed",
        null
      ],
      [
        logOf(v1.registry, eventOf("NewResolver"), { node, resolver: v1.publicResolver }),
        "resolver",
        "resolver_changed",
        null
      ],
      [
        logOf(v1.baseRegistrar, eventOf("Transfer", ["from", "to", "tokenId"]), {
          from: alice,
          to: stranger,
          tokenId: 1n
        }),
        "transfer",
        "token_transferred",
        null
      ],
      [
        logOf(
          v1.ethRegistrarController,
          eventOf("NameRegistered", ["label", "labelhash", "owner", "baseCost", "premium", "expires", "referrer"]),
          {
            label: "nick",
            labelhash: labelhash("nick"),
            owner: alice,
            baseCost: 1n,
            premium: 0n,
            expires: 2n,
            referrer: numberToHex(0, { size: 32 })
          }
        ),
        "registration",
        "registration_granted",
        "nick.eth"
      ],
      [
        logOf(v1.ethRegistrarController, eventOf("NameRenewed", ["name", "label", "cost", "expires"]), {
          name: "nick",
          label: labelhash("nick"),
          cost: 1n,
          expires: 2n
        }),
        "renewal",
        "registration_renewed",
        "nick.eth"
      ],
      [
        logOf(v1.nameWrapper, eventOf("NameWrapped"), {
          node,
          name: dns("nick.eth"),
          owner: alice,
          fuses: 0,
          expiry: 1n
        }),
        "token",
        "name_wrapped",
        "nick.eth"
      ],
      [
        logOf(v1.publicResolver, eventOf("TextChanged", ["node", "indexedKey", "key", "value"]), {
          node,
          indexedKey: "url",
          key: "url",
          value: "https://x.example"
        }),
        "record",
        "record_changed",
        null
      ],
      [
        logOf(v1.publicResolver, eventOf("VersionChanged"), { node, newVersion: 1n }),
        "record",
        "record_version_changed",
        null
      ],
      [
        logOf(v1.dnsRegistrar, eventOf("Claim"), { node, owner: alice, name: dns("example.com"), inception: 1 }),
        "registration",
        "registration_granted",
        "example.com"
      ]
    ]

    const events = Event.decode(ens, { logs: cases.map(([log]) => log) })

    assert.deepStrictEqual(
      events.map((event) => [event.type, event.action, event.name, event.protocol]),
      cases.map(([, type, action, name]) => [type, action, name, "v1"])
    )
    assert.strictEqual(events[0]?.event, "NewOwner")
    assert.strictEqual(events[0]?.node, node)
    assert.strictEqual(events[7]?.args["value"], "https://x.example")
  })

  it("names ENSv2 registrations from the registry that holds the label, and marks ENSv2 events", () => {
    const tokenId = BigInt(labelhash("nick"))
    const registered = { tokenId, labelHash: labelhash("nick"), label: "nick", owner: alice, expiry: 1n, sender: alice }

    const events = Event.decode(ens, {
      logs: [
        logOf(v2.contracts.ethRegistry, eventOf("LabelRegistered"), registered),
        logOf(v2.contracts.rootRegistry, eventOf("LabelReserved"), { ...registered, label: "box" }),
        logOf(v2.contracts.ethRegistry, eventOf("TokenRegenerated"), { oldTokenId: tokenId, newTokenId: tokenId + 1n }),
        logOf(v2.contracts.publicResolver, eventOf("TextUpdated"), {
          recordId: 1n,
          keyHash: "url",
          key: "url",
          value: "x"
        }),
        // A user registry the deployment does not list.
        logOf(stranger, eventOf("LabelRegistered"), registered)
      ]
    })

    assert.deepStrictEqual(events.map((event) => [event.type, event.action, event.protocol, event.name]), [
      ["registration", "registration_granted", "v2", "nick.eth"],
      ["reservation", "registration_reserved", "v2", "box"],
      ["token", "token_regenerated", "v2", null],
      ["record", "record_changed", "v2", null],
      ["registration", "registration_granted", "v2", null]
    ])
  })

  it("reads a transfer to the Graveyard and a registration by a migration controller as migrations", () => {
    const events = Event.decode(ens, {
      logs: [
        logOf(v1.registry, eventOf("Transfer", ["node", "owner"]), { node, owner: v2.migration.graveyard }),
        logOf(v2.contracts.ethRegistry, eventOf("LabelRegistered"), {
          tokenId: 1n,
          labelHash: labelhash("nick"),
          label: "nick",
          owner: alice,
          expiry: 1n,
          sender: v2.migration.unlockedMigrationController
        })
      ]
    })

    assert.deepStrictEqual(events.map((event) => [event.type, event.action]), [
      ["migration", "migration_applied"],
      ["migration", "migration_applied"]
    ])
  })

  it("has no protocol for record events of a resolver the deployment does not list", () => {
    const [event] = Event.decode(ens, {
      logs: [
        logOf(stranger, eventOf("TextChanged", ["node", "indexedKey", "key", "value"]), {
          node,
          indexedKey: "url",
          key: "url",
          value: "x"
        })
      ]
    })

    assert.strictEqual(event?.protocol, null)
    assert.strictEqual(event?.type, "record")
  })

  it("skips logs that are not ENS events, that do not decode, or that are pending", () => {
    const text = logOf(v1.publicResolver, eventOf("TextChanged", ["node", "indexedKey", "key", "value"]), {
      node,
      indexedKey: "url",
      key: "url",
      value: "x"
    })
    // An ERC-20 transfer shares ERC-721's topic but indexes only two arguments.
    const erc20 = {
      ...logOf(stranger, eventOf("Transfer", ["from", "to", "tokenId"]), { from: alice, to: stranger, tokenId: 1n })
    }
    erc20.data = numberToHex(5, { size: 32 })
    erc20.topics = erc20.topics.slice(0, 3) as [Hex, ...Array<Hex>]

    const events = Event.decode(ens, {
      logs: [
        { ...text, data: "0x1234" },
        { ...text, topics: [numberToHex(9, { size: 32 })] },
        { ...text, topics: [] },
        erc20,
        { ...text, blockNumber: null, transactionHash: null, logIndex: null, blockHash: null, transactionIndex: null },
        // An ENS event ensforge does not report.
        logOf(v1.publicResolver, eventOf("Approval"), { owner: alice, approved: stranger, tokenId: 1n }),
        text
      ] as ReadonlyArray<Log>
    })

    assert.deepStrictEqual(events.map((event) => event.logIndex), [text.logIndex])
  })

  it("decodes the logs of receipts after the logs, and matches the Effect API", () => {
    const first = logOf(v1.registry, eventOf("NewResolver"), { node, resolver: v1.publicResolver })
    const second = logOf(v1.publicResolver, eventOf("AddrChanged"), { node, a: alice })
    const receipt = { logs: [second] } as unknown as TransactionReceipt

    const promise = Event.decode(ens, { logs: [first], receipts: [receipt] })
    const effect = Effect.runSync(
      Effects.Event.decode({ logs: [first], receipts: [receipt] }).pipe(
        Effect.provideService(Effects.Ensforge.Ensforge, ens)
      )
    )

    assert.deepStrictEqual(promise.map((event) => event.event), ["NewResolver", "AddrChanged"])
    assert.deepStrictEqual(effect, promise)
  })
})
