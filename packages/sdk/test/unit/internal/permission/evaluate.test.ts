import { assert, describe, it } from "@effect/vitest"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import type { V1Data } from "@ensforge/sdk/internal/name/read"
import type { RegistryState } from "@ensforge/sdk/internal/name/state"
import { explainDenied } from "@ensforge/sdk/internal/permission/check"
import { type Check, evaluate, type Operation, parentReach } from "@ensforge/sdk/internal/permission/evaluate"
import type { Facts, ResolverFacts } from "@ensforge/sdk/internal/permission/facts"
import * as Option from "effect/Option"
import { type Address, zeroAddress } from "viem"

const me: Address = "0x0000000000000000000000000000000000000001"
const owner: Address = "0x0000000000000000000000000000000000000002"
const registry: Address = "0x0000000000000000000000000000000000000003"
const resolver: Address = "0x0000000000000000000000000000000000000005"
const nameWrapper: Address = "0x0000000000000000000000000000000000000006"
const baseRegistrar: Address = "0x0000000000000000000000000000000000000008"
const resource = BigInt(7)

const state: RegistryState = {
  name: "name.eth",
  kind: "v2-native",
  protocol: "v2",
  status: "registered",
  owner: me,
  manager: null,
  registrant: null,
  registry,
  subregistry: null,
  resolver: null,
  expiry: null,
  gracePeriodEnd: null,
  tokenId: resource,
  resource,
  ttl: null,
  wrapped: false,
  migrated: false,
  reachable: true,
  available: false,
  renewable: true
}

interface Overrides {
  readonly state?: Partial<RegistryState>
  readonly fuses?: number
  readonly wrapperOutOfSync?: boolean
  readonly operator?: boolean
  readonly roles?: bigint
  readonly rootRoles?: bigint
  readonly resolver?: ResolverFacts | null
  readonly registrarOperator?: boolean
  readonly registrarApproved?: boolean
  readonly holderRoles?: bigint
  readonly rootOnlyRenewal?: boolean
}

const factsOf = (overrides: Overrides = {}): Facts => ({
  account: me,
  state: { ...state, ...overrides.state },
  fuses: overrides.fuses ?? 0,
  wrapperOutOfSync: overrides.wrapperOutOfSync ?? false,
  nameWrapper,
  baseRegistrar,
  operator: overrides.operator ?? false,
  registrarOperator: overrides.registrarOperator ?? false,
  registrarApproved: overrides.registrarApproved ?? false,
  holderRoles: overrides.holderRoles ?? BigInt(0),
  roles: overrides.roles ?? BigInt(0),
  rootRoles: overrides.rootRoles ?? BigInt(0),
  rootOnlyRenewal: overrides.rootOnlyRenewal ?? true,
  resolver: overrides.resolver ?? null
})

const outcome = (check: Check): string => {
  switch (check._tag) {
    case "Allowed":
      return `allowed via ${check.authority} on ${check.contract}`
    case "Denied":
      return check.reason._tag === "MissingRoles"
        ? `MissingRoles ${check.reason.roleNames.join("+")} on ${check.contract}`
        : `${check.reason._tag} on ${check.contract}`
    case "Unsupported":
      return "unsupported"
    case "Unknown":
      return `unknown on ${check.contract}`
  }
}

const check = (overrides: Overrides, operation: Operation) => outcome(evaluate(factsOf(overrides), operation))

const permissioned = (rootRoles = BigInt(0), resourceRoles = new Map<bigint, bigint>()): ResolverFacts => ({
  _tag: "Roles",
  address: resolver,
  rootRoles,
  resourceRoles
})

const nodeBased = (overrides: Partial<Extract<ResolverFacts, { _tag: "Owner" }>> = {}): ResolverFacts => ({
  _tag: "Owner",
  address: resolver,
  owner: me,
  operator: false,
  delegate: false,
  publicResolver: false,
  ...overrides
})

const text = { record: "text", key: "url" } as const

describe("evaluate", () => {
  it("leaves names that are not registered to the write's own checks", () => {
    for (const status of ["available", "grace", "expired", "reserved", "external"] as const) {
      assert.strictEqual(check({ state: { status } }, "setResolver"), "unsupported", status)
      assert.strictEqual(check({ state: { status }, resolver: nodeBased() }, text), "unsupported", status)
    }
  })

  it("sets an ENSv2 name's resolver with the setResolver role on its token or registry root", () => {
    const cases = [
      [BigInt(0), `MissingRoles setResolver on ${registry}`],
      [Roles.registry.setSubregistry, `MissingRoles setResolver on ${registry}`],
      [Roles.registry.setResolver, `allowed via roles on ${registry}`]
    ] as const

    for (const [roles, expected] of cases) {
      assert.strictEqual(check({ roles }, "setResolver"), expected)
    }
  })

  it("names the role and the resource an ENSv2 refusal misses", () => {
    const denied = evaluate(factsOf(), "setResolver")

    assert.deepInclude(denied._tag === "Denied" ? denied.reason : undefined, {
      roles: Roles.registry.setResolver,
      roleNames: ["setResolver"],
      resource
    })
  })

  it("sets a wrapped name's resolver as its owner or an operator until cannotSetResolver is burned", () => {
    const wrapped = { protocol: "v1", kind: "v1-wrapped", wrapped: true } as const
    const cases = [
      [{ state: wrapped }, `allowed via owner on ${nameWrapper}`],
      [{ state: { ...wrapped, owner } }, `NotOwner on ${nameWrapper}`],
      [{ state: { ...wrapped, owner }, operator: true }, `allowed via operator on ${nameWrapper}`],
      [{ state: wrapped, fuses: Fuses.nameWrapper.cannotSetResolver }, `FuseBurned on ${nameWrapper}`],
      [{ state: wrapped, fuses: Fuses.nameWrapper.cannotSetTtl }, `allowed via owner on ${nameWrapper}`]
    ] as const

    for (const [overrides, expected] of cases) {
      assert.strictEqual(check(overrides, "setResolver"), expected)
    }
  })

  it("sets an unwrapped name's resolver as its registry owner or an operator, not as the registrant", () => {
    const unwrapped = { protocol: "v1", kind: "v1-unwrapped", registrant: me } as const
    const cases = [
      [{ state: { ...unwrapped, manager: me, owner } }, `allowed via owner on ${registry}`],
      [{ state: { ...unwrapped, manager: owner } }, `NotOwner on ${registry}`],
      [{ state: { ...unwrapped, manager: owner }, operator: true }, `allowed via operator on ${registry}`]
    ] as const

    for (const [overrides, expected] of cases) {
      assert.strictEqual(check(overrides, "setResolver"), expected)
    }
  })

  it("transfers an ENSv2 name as its holder or operator while the holder keeps canTransferAdmin on the token", () => {
    const cases = [
      [{ holderRoles: Roles.registry.canTransferAdmin }, `allowed via owner on ${registry}`],
      [{ holderRoles: Roles.registry.canTransferAdmin, state: { owner } }, `NotOwner on ${registry}`],
      [
        { holderRoles: Roles.registry.canTransferAdmin, state: { owner }, operator: true },
        `allowed via operator on ${registry}`
      ],
      [
        { rootRoles: Roles.registry.canTransferAdmin, roles: Roles.registry.canTransferAdmin },
        `TransferDisallowed on ${registry}`
      ]
    ] as const

    for (const [overrides, expected] of cases) {
      assert.strictEqual(check(overrides, "transfer"), expected)
    }
  })

  it("moves and reclaims a .eth name's registrar token as its registrant or the registrant's operator", () => {
    const unwrapped = { protocol: "v1", kind: "v1-unwrapped", manager: me, registrant: owner } as const
    const cases = [
      [{ state: unwrapped }, `NotOwner on ${baseRegistrar}`],
      [{ state: unwrapped, operator: true }, `NotOwner on ${baseRegistrar}`],
      [{ state: unwrapped, registrarOperator: true }, `allowed via operator on ${baseRegistrar}`],
      [{ state: { ...unwrapped, registrant: me } }, `allowed via owner on ${baseRegistrar}`]
    ] as const

    for (const [overrides, expected] of cases) {
      assert.strictEqual(check(overrides, "transfer"), expected)
      assert.strictEqual(check(overrides, "reclaim"), expected)
    }
    assert.strictEqual(check({ state: unwrapped }, "setManager"), `allowed via owner on ${registry}`)
    assert.strictEqual(check({ state: { ...unwrapped, registrant: null } }, "reclaim"), "unsupported")
  })

  it("lets a .eth name's token-approved address move and reclaim it, but not approve another", () => {
    const unwrapped = { protocol: "v1", kind: "v1-unwrapped", manager: me, registrant: owner } as const

    assert.strictEqual(
      check({ state: unwrapped, registrarApproved: true }, "transfer"),
      `allowed via approved on ${baseRegistrar}`
    )
    assert.strictEqual(
      check({ state: unwrapped, registrarApproved: true }, "reclaim"),
      `allowed via approved on ${baseRegistrar}`
    )
    assert.strictEqual(check({ state: unwrapped, registrarApproved: true }, "approve"), `NotOwner on ${baseRegistrar}`)
    assert.strictEqual(
      check({ state: unwrapped, registrarOperator: true }, "approve"),
      `allowed via operator on ${baseRegistrar}`
    )
  })

  it("lets the owner of a name the NameWrapper counts as expired only approve its token", () => {
    const lapsed = {
      state: { protocol: "v1", kind: "v1-wrapped", wrapped: true },
      wrapperOutOfSync: true
    } as const
    for (const operation of ["setResolver", "transfer", "manageSubnames", "unwrap", "burnFuses"] as const) {
      assert.strictEqual(check(lapsed, operation), `NotOwner on ${nameWrapper}`, operation)
    }
    assert.strictEqual(check(lapsed, "approve"), `allowed via owner on ${nameWrapper}`)
  })

  it("guards a wrapped name's unwrap, own fuses and token approval with their fuses", () => {
    const wrapped = { protocol: "v1", kind: "v1-wrapped", wrapped: true } as const
    const cases = [
      ["unwrap", Fuses.nameWrapper.cannotUnwrap],
      ["burnFuses", Fuses.nameWrapper.cannotBurnFuses],
      ["approve", Fuses.nameWrapper.cannotApprove]
    ] as const

    for (const [operation, fuse] of cases) {
      assert.strictEqual(check({ state: wrapped }, operation), `allowed via owner on ${nameWrapper}`, operation)
      assert.strictEqual(check({ state: wrapped, fuses: fuse }, operation), `FuseBurned on ${nameWrapper}`, operation)
      assert.strictEqual(check({ state: { ...wrapped, owner } }, operation), `NotOwner on ${nameWrapper}`, operation)
      assert.strictEqual(check({}, operation), "unsupported", operation)
    }
  })

  describe("records", () => {
    it("leaves a name without a writable resolver to the write's own checks", () => {
      assert.strictEqual(check({ resolver: null }, text), "unsupported")
      assert.strictEqual(check({ resolver: { _tag: "Closed", address: resolver } }, text), "unsupported")
    })

    it("needs the record's PermissionedResolver role at the root or on the record's resource", () => {
      const url = Roles.resolverResource({ text: "url" })
      const cases = [
        [permissioned(), `MissingRoles setText on ${resolver}`],
        [permissioned(Roles.resolver.setAddr), `MissingRoles setText on ${resolver}`],
        [permissioned(Roles.resolver.setText), `allowed via roles on ${resolver}`],
        [permissioned(BigInt(0), new Map([[url, Roles.resolver.setText]])), `allowed via roles on ${resolver}`],
        [
          permissioned(BigInt(0), new Map([[Roles.resolverResource({ text: "avatar" }), Roles.resolver.setText]])),
          `MissingRoles setText on ${resolver}`
        ]
      ] as const

      for (const [facts, expected] of cases) {
        assert.strictEqual(check({ resolver: facts }, text), expected)
      }
    })

    it("maps each record to its PermissionedResolver role", () => {
      const cases = [
        [{ record: "data", key: "k" }, "setData"],
        [{ record: "address", coinType: BigInt(60) }, "setAddr"],
        [{ record: "abi", contentType: BigInt(1) }, "setAbi"],
        [{ record: "interface", interfaceId: "0x01ffc9a7" }, "setInterface"],
        [{ record: "contentHash" }, "setContenthash"],
        [{ record: "name" }, "setName"],
        [{ record: "link" }, "link"]
      ] as const

      for (const [operation, role] of cases) {
        assert.strictEqual(check({ resolver: permissioned() }, operation), `MissingRoles ${role} on ${resolver}`)
        assert.strictEqual(
          check({ resolver: permissioned(Roles.resolver[role]) }, operation),
          `allowed via roles on ${resolver}`
        )
      }
      assert.strictEqual(
        check({ resolver: permissioned(Roles.enhancedAccessControl.allRoles) }, { record: "pubkey" }),
        "unsupported"
      )
    })

    it("lets the owner, an operator or a delegate write to a resolver that authorizes by node", () => {
      const cases = [
        [nodeBased(), `allowed via owner on ${resolver}`],
        [nodeBased({ owner }), `NotOwner on ${resolver}`],
        [nodeBased({ owner: null }), `NotOwner on ${resolver}`],
        [nodeBased({ owner, operator: true }), `allowed via operator on ${resolver}`],
        [nodeBased({ owner, delegate: true }), `allowed via delegate on ${resolver}`],
        [nodeBased({ owner, operator: undefined, delegate: undefined }), `unknown on ${resolver}`],
        // An early PublicResolver without approvals lets its owner write, and no one else ensforge can tell.
        [
          nodeBased({ operator: undefined, delegate: undefined, publicResolver: true }),
          `allowed via owner on ${resolver}`
        ],
        [
          nodeBased({ owner, operator: undefined, delegate: undefined, publicResolver: true }),
          `NotOwner on ${resolver}`
        ]
      ] as const

      for (const [facts, expected] of cases) {
        assert.strictEqual(check({ resolver: facts }, text), expected)
      }
    })
  })
})

describe("subname operations", () => {
  it("renews an ENSv2 name only with renew at its registry's root (#505)", () => {
    assert.strictEqual(check({ roles: Roles.registry.renew }, "renew"), `MissingRoles renew on ${registry}`)
    assert.strictEqual(
      check({ roles: Roles.registry.renew, rootRoles: Roles.registry.renew }, "renew"),
      `allowed via roles on ${registry}`
    )
  })

  it("renews an ENSv2 name with renew on its token when its registry predates #505 (KL-23)", () => {
    assert.strictEqual(
      check({ roles: Roles.registry.renew, rootOnlyRenewal: false }, "renew"),
      `allowed via roles on ${registry}`
    )
    assert.strictEqual(check({ rootOnlyRenewal: false }, "renew"), `MissingRoles renew on ${registry}`)
  })

  it("clears a wrapped name's record as its holder until any fuse of the fields it writes is burned", () => {
    const wrapped = { protocol: "v1", kind: "v1-wrapped", wrapped: true } as const

    assert.strictEqual(check({ state: wrapped }, "clearRecord"), `allowed via owner on ${nameWrapper}`)
    for (const fuse of ["cannotUnwrap", "cannotTransfer", "cannotSetResolver", "cannotSetTtl"] as const) {
      assert.strictEqual(
        check({ state: wrapped, fuses: Fuses.nameWrapper[fuse] }, "clearRecord"),
        `FuseBurned on ${nameWrapper}`
      )
    }
  })

  it("extends a wrapped name's expiry as its holder only with canExtendExpiry", () => {
    const wrapped = { protocol: "v1", kind: "v1-wrapped", wrapped: true } as const

    assert.strictEqual(check({ state: wrapped }, "renew"), `FuseBurned on ${nameWrapper}`)
    assert.strictEqual(
      check({ state: wrapped, fuses: Fuses.nameWrapper.canExtendExpiry }, "renew"),
      `allowed via owner on ${nameWrapper}`
    )
  })
})

describe("explainDenied", () => {
  it("explains the first denied check as an AuthorizationError at its contract, past the ones it cannot judge", () => {
    const facts = factsOf({ resolver: permissioned() })
    const checks = [
      evaluate(factsOf({ state: { status: "expired" } }), "setResolver"),
      evaluate(facts, text),
      evaluate(facts, "setResolver")
    ]

    const error = Option.getOrUndefined(explainDenied(checks, { account: me }))

    assert.strictEqual(error?.reason._tag, "MissingRoles")
    assert.strictEqual(error?.contract, resolver)
    assert.strictEqual(error?.account, me)
  })

  it("explains nothing when every check passes or cannot be judged", () => {
    const checks = [
      evaluate(factsOf({ roles: Roles.registry.setResolver }), "setResolver"),
      { _tag: "Unknown", contract: resolver } as const
    ]

    assert.isTrue(Option.isNone(explainDenied(checks, {})))
  })
})

describe("parentReach", () => {
  const now = BigInt(1_000_000)
  const later = now + BigInt(86_400)
  const earlier = now - BigInt(86_400)
  const pcc = Fuses.nameWrapper.parentCannotControl
  const ccs = Fuses.nameWrapper.cannotCreateSubdomain

  // `getData` as the NameWrapper answers it: an expired name's fuses are cleared, an emancipated one's holder too.
  const child = (registryOwner: Address, wrapper: V1Data["wrapper"]): V1Data => ({
    registry,
    registryOwner,
    resolver: zeroAddress,
    ttl: BigInt(0),
    wrapper,
    registrar: undefined
  })
  const reach = (subname: V1Data, parentFuses: number) => {
    const blocked = parentReach(subname, parentFuses, now)

    return Option.isNone(blocked) ? "reaches" : blocked.value.detail ?? ""
  }

  it("lets the parent recreate an expired subname without a holder unless the parent burned cannotCreateSubdomain", () => {
    const cases = [
      ["never wrapped", child(owner, { owner: zeroAddress, fuses: 0, expiry: BigInt(0) })],
      ["stale PCC, expired", child(owner, { owner: zeroAddress, fuses: 0, expiry: earlier })],
      ["expired emancipated (W0)", child(nameWrapper, { owner: zeroAddress, fuses: 0, expiry: earlier })],
      ["expired, registry owner cleared", child(zeroAddress, { owner, fuses: 0, expiry: earlier })]
    ] as const

    for (const [label, subname] of cases) {
      assert.strictEqual(reach(subname, 0), "reaches", label)
      assert.strictEqual(reach(subname, ccs), "the parent burned cannotCreateSubdomain", label)
    }
  })

  it("refuses a subname that burned parentCannotControl until its expiry, also once its holder unwrapped it", () => {
    const live = child(nameWrapper, { owner, fuses: pcc, expiry: later })
    const stale = child(owner, { owner: zeroAddress, fuses: pcc, expiry: later })

    assert.match(reach(live, ccs), /parentCannotControl, which protects it from its parent until /u)
    assert.match(reach(stale, 0), /parentCannotControl/u)
  })

  it("reaches a held subname that never burned parentCannotControl, whatever the parent burned", () => {
    assert.strictEqual(reach(child(nameWrapper, { owner, fuses: 0, expiry: later }), ccs), "reaches")
    assert.strictEqual(reach(child(nameWrapper, { owner, fuses: 0, expiry: earlier }), ccs), "reaches")
  })
})
