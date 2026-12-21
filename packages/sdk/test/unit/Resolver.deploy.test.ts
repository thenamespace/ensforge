import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments, VerifiableProxy } from "@ensforge/contracts"
import { Ensforge, Resolver, Role, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Struct from "effect/Struct"
import { decodeFunctionData, type Hex } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const routeAccount = "0x00000000000000000000000000000000000000bb"
const delegate = "0x00000000000000000000000000000000000000cc"
const layer = Ensforge.layer({ chain: mainnet, account: signer })
const factory = Deployments.mainnet.v2.verifiableFactories.resolvers

// The deployProxy call's salt and the grants its `initialize` makes.
const deployed = (calls: ReadonlyArray<{ readonly data: Hex }>) => {
  const deploy = decodeFunctionData({ abi: Abis.v2.verifiableFactory, data: calls[0]!.data })
  const [, salt, data] = deploy.args as readonly [Hex, bigint, Hex]
  const init = decodeFunctionData({ abi: Abis.v2.permissionedResolver, data })

  return { salt, grants: init.args?.[0] }
}

describe("Resolver.deploy", () => {
  it.effect("deploys from the route's account, which gets every role with the signer (H5, M30)", () =>
    Effect.gen(function*() {
      const via = Write.via({ id: "account", sender: () => Effect.succeed(routeAccount) })

      const plan = yield* Write.prepare(Resolver.deploy(), { via })
      const { salt, grants } = deployed(plan.calls)

      assert.strictEqual(plan.account, signer.address)
      assert.deepStrictEqual(plan.deploys, [{
        contract: "resolver",
        address: VerifiableProxy.predictAddress({ factory, deployer: routeAccount, salt })
      }])
      assert.deepStrictEqual(grants, [
        { account: routeAccount, roleBitmap: Role.all },
        { account: signer.address, roleBitmap: Role.all }
      ])
    }).pipe(Effect.provide(layer)))

  it.effect("gives the owner every role, then the grants", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(Resolver.deploy({
        owner: delegate,
        grants: [{ account: signer.address, roles: ["setText", "setAddr"] }]
      }))
      const { grants } = deployed(plan.calls)

      assert.deepStrictEqual(grants, [
        { account: delegate, roleBitmap: Role.all },
        { account: signer.address, roleBitmap: Role.resolver.setText | Role.resolver.setAddr }
      ])
    }).pipe(Effect.provide(layer)))

  it.effect.each(
    [
      ["records without a name", { records: { texts: { url: "x" } } }, "InvalidArgument"],
      ["an owner that is not an address", { owner: "0x12" as `0x${string}` }, "InvalidAddress"],
      [
        "a role the resolver does not define",
        { grants: [{ account: delegate, roles: ["nope" as never] }] },
        "InvalidRoles"
      ],
      ["a negative role bitmap", { grants: [{ account: delegate, roles: -1n }] }, "InvalidRoles"]
    ] as const
  )("refuses %s", ([, options, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.prepare(Resolver.deploy(options)))

      assert.strictEqual(error._tag, "InputError")
      assert.strictEqual(error.reason._tag, reason)
    }).pipe(Effect.provide(layer)))

  it.effect("refuses a deployment without ENSv2", () =>
    Effect.gen(function*() {
      const v1Only = Ensforge.layer({
        chain: mainnet,
        account: signer,
        deployment: Struct.omit(Deployments.mainnet, ["v2"])
      })

      const error = yield* Effect.flip(Write.prepare(Resolver.deploy())).pipe(Effect.provide(v1Only))

      assert.strictEqual(error._tag, "ConfigError")
      assert.strictEqual(error.reason._tag, "UnsupportedOnDeployment")
    }))
})
