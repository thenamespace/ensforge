import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as AuthorizationError from "@ensforge/sdk/AuthorizationError"
import type { Check } from "@ensforge/sdk/internal/permission/evaluate"
import type { V1Facts } from "@ensforge/sdk/internal/subname/load"
import { removeRoute } from "@ensforge/sdk/internal/subname/v1Remove"
import { type Changes, updateRoute } from "@ensforge/sdk/internal/subname/v1Update"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, decodeFunctionData, labelhash, namehash, zeroAddress } from "viem"

const signer: Address = "0x0000000000000000000000000000000000000001"
const other: Address = "0x0000000000000000000000000000000000000002"
const registry: Address = "0x0000000000000000000000000000000000000003"
const nameWrapper: Address = "0x0000000000000000000000000000000000000004"
const resolver: Address = "0x0000000000000000000000000000000000000005"

const allowed: Check = { _tag: "Allowed", authority: "owner", contract: registry }
const notOwner: Check = { _tag: "Denied", reason: new AuthorizationError.NotOwner({}), contract: registry }
const fuse: Check = {
  _tag: "Denied",
  reason: new AuthorizationError.FuseBurned({ detail: "cannotUnwrap is burned" }),
  contract: nameWrapper
}
const stale = Option.some(new AuthorizationError.FuseBurned({ detail: "stale parentCannotControl" }))

interface Overrides {
  readonly parentWrapped?: boolean
  readonly held?: V1Facts["held"]
  readonly parent?: Check
  readonly extendsChildren?: boolean
  readonly holder?: Check
  readonly reach?: V1Facts["reach"]
  readonly label?: string | undefined
  readonly fuses?: number
}

const factsOf = (overrides: Overrides): V1Facts => {
  const holder = overrides.holder ?? notOwner
  const held = overrides.held ?? "U"

  return {
    context: { ensName: "sub.parent.eth" },
    signer,
    registry,
    nameWrapper,
    node: namehash("sub.parent.eth"),
    parentNode: namehash("parent.eth"),
    labelhash: labelhash("sub"),
    label: "label" in overrides ? overrides.label : "sub",
    parentWrapped: overrides.parentWrapped ?? false,
    parentExpiry: BigInt(1000),
    held,
    current: {
      registryOwner: held === "U" ? other : nameWrapper,
      resolver,
      ttl: BigInt(0),
      wrapperOwner: held === "W" ? other : zeroAddress,
      expiry: BigInt(100),
      fuses: overrides.fuses ?? 0
    },
    parent: overrides.parent ?? notOwner,
    extendsChildren: overrides.extendsChildren
      ?? (overrides.parentWrapped === true && overrides.parent?._tag === "Allowed"),
    reach: overrides.reach ?? Option.none(),
    holder: { clearRecord: holder, setResolver: holder, transfer: holder, renew: holder }
  }
}

const abis = [...Abis.v1.ensRegistry, ...Abis.v1.nameWrapper]

// The route's id and the functions it calls, on which contract: `R5 NW.setSubnodeOwner,NW.setSubnodeRecord`.
const described = (
  result: Result.Result<
    { readonly id: string; readonly calls: ReadonlyArray<{ readonly to: Address; readonly data: `0x${string}` }> },
    { readonly reason: { readonly _tag: string } }
  >
) =>
  Result.match(result, {
    onFailure: (error) => `refused ${error.reason._tag}`,
    onSuccess: (route) =>
      `${route.id} ${
        route.calls.map((call) =>
          `${call.to === nameWrapper ? "NW" : "REG"}.${decodeFunctionData({ abi: abis, data: call.data }).functionName}`
        ).join(",")
      }`
  })

describe("removeRoute", () => {
  it("picks each row of table 1a in the selection order, or the first unmet requirement", () => {
    const rows: ReadonlyArray<readonly [string, Overrides, string]> = [
      ["R1 unwrapped parent, unwrapped child", { parent: allowed }, "R1 REG.setSubnodeRecord"],
      ["R1 over the holder route", { parent: allowed, holder: allowed }, "R1 REG.setSubnodeRecord"],
      [
        "R7 holder of a wrapped child under an unwrapped parent",
        { held: "W", holder: allowed, parent: allowed },
        "R7 NW.setRecord"
      ],
      ["R3 parent only, wrapped child", { held: "W", parent: allowed }, "R3 REG.setSubnodeRecord"],
      [
        "R4 wrapped parent, wrapped child",
        { parentWrapped: true, held: "W", parent: allowed },
        "R4 NW.setSubnodeRecord"
      ],
      [
        "R5 wrapped parent, unwrapped child",
        { parentWrapped: true, parent: allowed },
        "R5 NW.setSubnodeOwner,NW.setSubnodeRecord"
      ],
      [
        "R5 wrapped parent, expired emancipated child",
        { parentWrapped: true, held: "W0", parent: allowed },
        "R5 NW.setSubnodeOwner,NW.setSubnodeRecord"
      ],
      [
        "R6 holder of an unwrapped child",
        { parentWrapped: true, holder: allowed, parent: allowed },
        "R6 REG.setRecord"
      ],
      ["R7 holder when the parent cannot reach the child", {
        parentWrapped: true,
        held: "W",
        holder: allowed,
        parent: allowed,
        reach: stale
      }, "R7 NW.setRecord"],
      ["R7 holder when the label is unknown", {
        parentWrapped: true,
        held: "W",
        holder: allowed,
        parent: allowed,
        label: undefined
      }, "R7 NW.setRecord"],
      [
        "R6 under an ENSv2 parent (R9)",
        { parent: { _tag: "Unsupported", detail: "v2" }, holder: allowed },
        "R6 REG.setRecord"
      ],
      [
        "parent blocked by a fuse",
        { parentWrapped: true, held: "W", parent: allowed, reach: stale },
        "refused FuseBurned"
      ],
      [
        "parent without the label",
        { parentWrapped: true, held: "W", parent: allowed, label: undefined },
        "refused InvalidName"
      ],
      ["holder blocked by a fuse", { parentWrapped: true, held: "W", holder: fuse }, "refused FuseBurned"],
      ["R8 expired emancipated child, not the parent", { parentWrapped: true, held: "W0" }, "refused NotOwner"],
      ["neither parent nor holder", {}, "refused NotOwner"]
    ]

    for (const [row, overrides, expected] of rows) {
      assert.strictEqual(described(removeRoute(factsOf(overrides))), expected, row)
    }
  })

  it("warns that R3 strands the wrapped child's token, and keeps R5's calls together", () => {
    const stranding = removeRoute(factsOf({ held: "W", parent: allowed }))
    const wrapThenDelete = removeRoute(factsOf({ parentWrapped: true, parent: allowed }))

    assert.deepStrictEqual(Result.getOrThrow(stranding).warnings.map((warning) => warning.code), [
      "WRAPPER_TOKEN_STRANDED"
    ])
    const [wrap] = Result.getOrThrow(wrapThenDelete).calls
    assert.deepStrictEqual(decodeFunctionData({ abi: Abis.v1.nameWrapper, data: wrap?.data ?? "0x" }).args, [
      namehash("parent.eth"),
      "sub",
      signer,
      0,
      BigInt(0)
    ])
  })
})

describe("updateRoute", () => {
  const rows: ReadonlyArray<readonly [string, Overrides, Changes, string]> = [
    ["U1 unwrapped parent, unwrapped child", { parent: allowed }, { owner: signer }, "U1 REG.setSubnodeRecord"],
    ["U1 refuses an expiry", { parent: allowed }, { expiry: BigInt(200) }, "refused UnsupportedProtocol"],
    [
      "U2 resolver only keeps the child wrapped",
      { held: "W", parent: allowed },
      { resolver },
      "U2 REG.setSubnodeRecord"
    ],
    [
      "U7 holder's owner change before U3",
      { held: "W", parent: allowed, holder: allowed },
      { owner: signer },
      "U7 NW.safeTransferFrom"
    ],
    [
      "U3 parent only owner change strands",
      { held: "W", parent: allowed },
      { owner: signer },
      "U3 REG.setSubnodeRecord"
    ],
    ["U3 cannot extend", { held: "W", parent: allowed }, { expiry: BigInt(200) }, "refused NotOwner"],
    [
      "U4 rewrite",
      { parentWrapped: true, held: "W", parent: allowed },
      { resolver, owner: signer },
      "U4 NW.setSubnodeRecord"
    ],
    [
      "U4 expiry alone, even out of reach",
      { parentWrapped: true, held: "W", parent: allowed, reach: stale, label: undefined },
      { expiry: BigInt(200) },
      "U4 NW.extendExpiry"
    ],
    [
      "U4 blocked by stale PCC",
      { parentWrapped: true, held: "W", parent: allowed, reach: stale },
      { resolver },
      "refused FuseBurned"
    ],
    [
      "U4 needs the label",
      { parentWrapped: true, held: "W", parent: allowed, label: undefined },
      { resolver },
      "refused InvalidName"
    ],
    ["U7 holder's every change in order", { parentWrapped: true, held: "W", holder: allowed }, {
      resolver,
      expiry: BigInt(200),
      owner: signer
    }, "U7 NW.setResolver,NW.extendExpiry,NW.safeTransferFrom"],
    [
      "U7 refused with the holder's fuse",
      { parentWrapped: true, held: "W", holder: fuse },
      { resolver },
      "refused FuseBurned"
    ],
    ["U8 holder of an unwrapped child, owner last", { parentWrapped: true, holder: allowed }, {
      owner: signer,
      resolver
    }, "U8 REG.setResolver,REG.setOwner"],
    [
      "U5' parent only under a wrapped parent",
      { parentWrapped: true, parent: allowed },
      { resolver },
      "refused NameNotWrapped"
    ],
    [
      "U6 expired emancipated child",
      { parentWrapped: true, held: "W0", parent: allowed },
      { resolver },
      "refused NameExpired"
    ],
    ["fuses only through the parent", { parentWrapped: true, held: "W", holder: allowed }, {
      fuses: Fuses.nameWrapper.cannotUnwrap
    }, "refused NotOwner"],
    ["neither", {}, { resolver }, "refused NotOwner"]
  ]

  it("picks each row of table 1b in the selection order, or the first unmet requirement", () => {
    for (const [row, overrides, changes, expected] of rows) {
      assert.strictEqual(described(updateRoute(factsOf(overrides), changes)), expected, row)
    }
  })

  it("keeps what an update leaves out", () => {
    const u2 = Result.getOrThrow(updateRoute(factsOf({ held: "W", parent: allowed }), { resolver: other }))
    const [call] = u2.calls

    assert.deepStrictEqual(decodeFunctionData({ abi: Abis.v1.ensRegistry, data: call?.data ?? "0x" }).args, [
      namehash("parent.eth"),
      labelhash("sub"),
      nameWrapper,
      other,
      BigInt(0)
    ])
  })
})
