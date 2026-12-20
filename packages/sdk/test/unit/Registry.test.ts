import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments, Roles, VerifiableProxy } from "@ensforge/contracts"
import { Ensforge, Registry, Role, Write } from "@ensforge/sdk/effect"
import { regeneratedTokenId } from "@ensforge/sdk/internal/registry/delegates"
import { attachCalls, requireNoSubregistry, rootRoles } from "@ensforge/sdk/internal/registry/deploy"
import { buildOf } from "@ensforge/sdk/internal/registry/inspect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import { decodeFunctionData, type Hex, maxUint256, zeroAddress } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const routeAccount = "0x00000000000000000000000000000000000000bb"
const delegate = "0x00000000000000000000000000000000000000cc"
const registry = "0x00000000000000000000000000000000000000dd"
const parentRegistry = "0x00000000000000000000000000000000000000ee"
const layer = Ensforge.layer({ chain: mainnet, account: signer })
const factory = Deployments.mainnet.v2.verifiableFactories.userRegistries

// The deployProxy call's implementation and salt, and the grants its `initialize` makes.
const deployed = (calls: ReadonlyArray<{ readonly data: Hex }>) => {
  const deploy = decodeFunctionData({ abi: Abis.v2.verifiableFactory, data: calls[0]!.data })
  const [implementation, salt, data] = deploy.args as readonly [Hex, bigint, Hex]
  const init = decodeFunctionData({ abi: Abis.v2.userRegistry, data })

  return { implementation, salt, grants: init.args?.[0] }
}

const TokenId = Schema.BigInt.check(Schema.isBetweenBigInt({ minimum: 0n, maximum: maxUint256 }))
const Regenerations = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000 }))

describe("Registry", () => {
  it.prop(
    "regenerates a token ID k times as k single regenerations",
    { tokenId: TokenId, k: Regenerations },
    ({ k, tokenId }) => {
      let stepped = tokenId
      for (let index = 0; index < k; index++) stepped = regeneratedTokenId(stepped, 1)

      return regeneratedTokenId(tokenId, k) === stepped
    }
  )

  it("bumps only the token ID's 32-bit version, which wraps", () => {
    const resource = 0xabcn << 32n

    assert.strictEqual(regeneratedTokenId(resource | 5n, 0), resource | 5n)
    assert.strictEqual(regeneratedTokenId(resource | 5n, 2), resource | 7n)
    assert.strictEqual(regeneratedTokenId(resource | 0xffffffffn, 1), resource)
  })

  // The ENS Explorer's lists (apps-monorepo `untrustedRegistry.ts`, `pendingUpgradeRegistry.ts`).
  it.each(
    [
      ["mainnet's first build", Deployments.mainnet, "0x75FF9AdBcFcE2469B097AC68f6Ae650EaE1351Bb", "untrusted"],
      [
        "mainnet's second build, in any case",
        Deployments.mainnet,
        "0xfaa23592aca10a6d8875b18ea86954e8eb6d8d72",
        "untrusted"
      ],
      ["a later mainnet build", Deployments.mainnet, "0xC927bCaA77cd7bE283518760896Be0CF3Cfbe08d", "earlier"],
      ["mainnet's latest build", Deployments.mainnet, "0x3269b830b61b3186Dc6d2f57Cab118E2FBC3E2df", "latest"],
      [
        "a Sepolia build before contracts-v2 #487",
        Deployments.sepolia,
        "0x9BD8a88719068D09ecee662f36C0E3856708366a",
        "untrusted"
      ],
      [
        "mainnet's first build on Sepolia",
        Deployments.sepolia,
        "0x75FF9AdBcFcE2469B097AC68f6Ae650EaE1351Bb",
        "unlisted"
      ],
      ["no proxy", Deployments.mainnet, null, null]
    ] as const
  )("tells the UserRegistry build of %s (A7-12)", (_, profile, implementation, expected) => {
    const { earlierImplementations, implementations } = profile.v2

    assert.strictEqual(
      buildOf(implementation, implementations.userRegistry, earlierImplementations.userRegistry),
      expected
    )
  })

  it("refuses to replace another subregistry unless asked (M20)", () => {
    const check = (current: Hex | null, replace?: boolean) =>
      requireNoSubregistry({ name: "alice.eth", current, registry, replace }, { operation: "Registry.attach" })

    assert.isTrue(Result.isSuccess(check(null)))
    assert.isTrue(Result.isSuccess(check(registry)))
    assert.isTrue(Result.isSuccess(check(delegate, true)))

    const refused = check(delegate)
    assert.isTrue(Result.isFailure(refused))
    if (Result.isFailure(refused)) {
      assert.strictEqual(refused.failure.reason._tag, "SubregistryExists")
      assert.strictEqual(refused.failure.contract, delegate)
    }
  })

  it("sets the parent after the subregistry, unless detaching or the label is unknown", () => {
    const attach = (registry: Hex, label: string | undefined) =>
      attachCalls({ parentRegistry, tokenId: 7n, registry, label }).map((call) => call.to)

    assert.deepStrictEqual(attach(registry, "alice"), [parentRegistry, registry])
    assert.deepStrictEqual(attach(registry, undefined), [parentRegistry])
    assert.deepStrictEqual(attach(zeroAddress, "alice"), [parentRegistry])
  })

  it("leaves emancipated owners without the roles that take subnames back", () => {
    assert.strictEqual(rootRoles(true) & Roles.registryBitmaps.unemancipated, 0n)
    assert.strictEqual(rootRoles(false) & Roles.registryBitmaps.unemancipated, Roles.registryBitmaps.unemancipated)
    assert.strictEqual(rootRoles(false) & Roles.registry.wasReserved, 0n)
    assert.strictEqual(rootRoles(true) & Roles.registry.upgrade, Roles.registry.upgrade)
  })

  it.effect("deploys a UserRegistry from the route's account, whose address is the write's value", () =>
    Effect.gen(function*() {
      const via = Write.via({ id: "account", sender: () => Effect.succeed(routeAccount) })

      const plan = yield* Write.prepare(Registry.deploy(), { via })
      const { implementation, salt, grants } = deployed(plan.calls)

      assert.strictEqual(plan.calls[0]?.to, factory.address)
      assert.strictEqual(implementation, Deployments.mainnet.v2.implementations.userRegistry)
      assert.deepStrictEqual(plan.deploys, [{
        contract: "registry",
        address: VerifiableProxy.predictAddress({ factory, deployer: routeAccount, salt })
      }])
      assert.deepStrictEqual(grants, [{ account: signer.address, roleBitmap: rootRoles(false) }])
    }).pipe(Effect.provide(layer)))

  it.effect("gives the owner the root roles, then the grants", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(Registry.deploy({
        owner: delegate,
        emancipated: true,
        grants: [{ account: signer.address, roles: ["registrar", "renew"] }]
      }))
      const { grants } = deployed(plan.calls)

      assert.deepStrictEqual(grants, [
        { account: delegate, roleBitmap: rootRoles(true) },
        { account: signer.address, roleBitmap: Role.registry.registrar | Role.registry.renew }
      ])
    }).pipe(Effect.provide(layer)))

  it.effect.each(
    [
      ["an owner that is not an address", { owner: "0x12" as Hex }, "InputError", "InvalidAddress"],
      [
        "a role registries do not define",
        { grants: [{ account: delegate, roles: ["setText" as never] }] },
        "InputError",
        "InvalidRoles"
      ],
      ["an invalid name to attach to", { attachTo: "a..eth" }, "InputError", "InvalidName"]
    ] as const
  )("refuses %s", ([, options, tag, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.prepare(Registry.deploy(options)))

      assert.strictEqual(error._tag, tag)
      assert.strictEqual(error.reason._tag, reason)
    }).pipe(Effect.provide(layer)))

  it.effect("refuses a deployment without ENSv2", () =>
    Effect.gen(function*() {
      const v1Only = Ensforge.layer({
        chain: mainnet,
        account: signer,
        deployment: Struct.omit(Deployments.mainnet, ["v2"])
      })

      const error = yield* Effect.flip(Write.prepare(Registry.deploy())).pipe(Effect.provide(v1Only))

      assert.strictEqual(error._tag, "ConfigError")
      assert.strictEqual(error.reason._tag, "UnsupportedOnDeployment")
    }))

  it.effect("refuses a target with both or neither of `name` and `registry`", () =>
    Effect.gen(function*() {
      const both = yield* Effect.flip(Registry.get({ name: "alice.eth", registry } as never))
      const neither = yield* Effect.flip(Registry.get({} as never))

      assert.strictEqual(both.reason._tag, "InvalidArgument")
      assert.strictEqual(neither.reason._tag, "InvalidArgument")
    }).pipe(Effect.provide(layer)))

  it.effect(
    "refuses the root name",
    () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(Registry.get({ name: "" }))

        assert.strictEqual(error._tag, "InputError")
        assert.strictEqual(error.reason._tag, "InvalidName")
      }).pipe(Effect.provide(layer)),
    { meta: { cases: ["M:C1"] } }
  )
})
