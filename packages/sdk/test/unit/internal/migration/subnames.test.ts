import { assert, describe, it } from "@effect/vitest"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Fuses from "@ensforge/contracts/Fuses"
import { type Fate, fateOf, listedSubnames, type Target } from "@ensforge/sdk/internal/migration/subnames"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import type { NameData } from "@ensforge/sdk/internal/name/read"
import { classify, toRegistryState } from "@ensforge/sdk/internal/name/state"
import * as Result from "effect/Result"
import { type Address, labelhash, maxUint64, zeroAddress } from "viem"

const deployment = Deployments.mainnet
const bob: Address = "0x000000000000000000000000000000000000b0b0"
const now = BigInt(1_800_000_000)
const expiry = BigInt(1_800_000_000 + 86_400 * 3)

// An ENSv1 subname of a locked name, as `load` reads it: `getData` already cleared the fuses of an expired token.
const child = (options: {
  readonly name?: string
  readonly wrapped: boolean
  readonly registryOwner?: Address
  readonly fuses?: number
  readonly expiry?: bigint
}) => {
  const data: NameData = {
    parts: partsOf(options.name ?? "child.locked.eth"),
    now,
    v1: {
      registry: deployment.v1.contracts.registry,
      registryOwner: options.registryOwner ?? (options.wrapped ? deployment.v1.contracts.nameWrapper : bob),
      resolver: zeroAddress,
      ttl: BigInt(0),
      wrapper: {
        owner: options.wrapped ? bob : zeroAddress,
        fuses: options.fuses ?? 0,
        expiry: options.expiry ?? BigInt(0)
      },
      registrar: undefined
    },
    v2: undefined,
    reachesV1: undefined
  }
  const kind = classify(data, deployment)

  return { data, kind, state: toRegistryState(data, kind, deployment), planned: {} }
}

const wrapperRegistry = (
  options: {
    readonly fuses?: number
    readonly ownerSends?: boolean
    readonly rule?: "emancipated" | "emancipated-with-v1-owner"
  } = {}
): Target => ({
  _tag: "wrapper",
  parent: "locked.eth",
  fuses: options.fuses ?? Fuses.nameWrapper.cannotUnwrap,
  ownerSends: options.ownerSends ?? true,
  rule: options.rule ?? "emancipated"
})

const emancipated = Fuses.nameWrapper.parentCannotControl
const stale: Fate = {
  _tag: "leave",
  reason:
    "it keeps PARENT_CANNOT_CONTROL until 2027-01-18T08:00:00.000Z; ENSv2 resolves it through the ENSv1 resolver until then"
}

describe("fateOf", () => {
  it("lets the holder of a wrapped emancipated child migrate it (D11.2)", () => {
    const fate = fateOf(child({ wrapped: true, fuses: emancipated, expiry }), wrapperRegistry())

    assert.deepStrictEqual(fate, { _tag: "separate" })
  })

  it("leaves an unwrapped child with stale PARENT_CANNOT_CONTROL behind until its NameWrapper expiry (D11.2)", () => {
    const before = child({ wrapped: false, fuses: emancipated, expiry })
    // `getData` reports no fuses once the expiry passed.
    const after = child({ wrapped: false, fuses: 0, expiry })

    assert.deepStrictEqual(fateOf(before, wrapperRegistry()), stale)
    assert.deepStrictEqual(fateOf(before, wrapperRegistry({ rule: "emancipated-with-v1-owner" })), stale)
    assert.deepStrictEqual(fateOf(after, wrapperRegistry()), { _tag: "register", expiry: maxUint64, extended: false })
  })

  it("leaves an abandoned emancipated child behind with the reason its WrapperRegistry has", () => {
    const abandoned = child({ wrapped: false, registryOwner: zeroAddress, fuses: emancipated, expiry })

    assert.deepStrictEqual(fateOf(abandoned, wrapperRegistry({ rule: "emancipated" })), stale)
    assert.deepStrictEqual(fateOf(abandoned, wrapperRegistry({ rule: "emancipated-with-v1-owner" })), {
      _tag: "leave",
      reason: "it is not an ENSv1 name"
    })
  })

  it("keeps a future wrapper expiry, and gives a passed one or none no expiry (L22)", () => {
    const user: Target = { _tag: "user" }

    assert.deepStrictEqual(fateOf(child({ wrapped: true, expiry: now + BigInt(1) }), user), {
      _tag: "register",
      expiry: now + BigInt(1),
      extended: false
    })
    assert.deepStrictEqual(fateOf(child({ wrapped: true, expiry: now }), user), {
      _tag: "register",
      expiry: maxUint64,
      extended: true
    })
    assert.deepStrictEqual(fateOf(child({ wrapped: false }), user), {
      _tag: "register",
      expiry: maxUint64,
      extended: false
    })
  })

  it("leaves children behind that their target cannot take", () => {
    const cannotCreate = wrapperRegistry({
      fuses: Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotCreateSubdomain
    })
    const unknown = child({ name: `[${labelhash("x").slice(2)}].locked.eth`, wrapped: false })

    assert.deepStrictEqual(fateOf(child({ wrapped: false }), cannotCreate), {
      _tag: "leave",
      reason: "locked.eth burned cannotCreateSubdomain"
    })
    assert.deepStrictEqual(fateOf(child({ wrapped: false }), wrapperRegistry({ ownerSends: false })), {
      _tag: "leave",
      reason: "only locked.eth's new owner can register it in its WrapperRegistry"
    })
    assert.strictEqual(fateOf(unknown, wrapperRegistry())._tag, "leave")
    assert.strictEqual(
      fateOf(child({ wrapped: true, fuses: Fuses.nameWrapper.cannotTransfer }), { _tag: "user" })._tag,
      "leave"
    )
  })
})

describe("listedSubnames", () => {
  it("takes subnames in full or relative to the name, once each", () => {
    const listed = listedSubnames("parent.eth", ["a", "b.a.parent.eth", "A.parent.eth"], {})

    assert.deepStrictEqual(Result.getOrThrow(listed), ["a.parent.eth", "b.a.parent.eth"])
  })

  it("refuses a subname of another name, and one known only by its labelhash", () => {
    const other = listedSubnames("parent.eth", ["a.other.eth"], {})
    const hashed = listedSubnames("parent.eth", [`[${labelhash("a").slice(2)}]`], {})

    assert.isTrue(Result.isFailure(other) && other.failure.reason._tag === "InvalidName")
    assert.isTrue(Result.isFailure(hashed) && hashed.failure.reason._tag === "InvalidName")
  })
})
