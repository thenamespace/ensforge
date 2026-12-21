import { assert, describe, it } from "@effect/vitest"
import { Role } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { maxUint256 } from "viem"

const RegistryNames = Schema.Array(Schema.Literals(Object.keys(Role.registry) as Array<Role.RegistryName>))
const ResolverNames = Schema.Array(Schema.Literals(Object.keys(Role.resolver) as Array<Role.ResolverName>))

const Bitmap = Schema.BigInt.check(Schema.isBetweenBigInt({ minimum: BigInt(0), maximum: maxUint256 }))

const sameNames = (left: ReadonlyArray<string>, right: ReadonlyArray<string>) =>
  new Set(left).size === new Set(right).size && left.every((name) => right.includes(name))

describe("Role", () => {
  it.prop(
    "reads back the registry roles a bitmap is built from",
    { names: RegistryNames },
    ({ names }) => sameNames(Role.toNames(Role.fromUnsafe(names, "registry"), "registry"), names)
  )

  it.prop(
    "reads back the resolver roles a bitmap is built from",
    { names: ResolverNames },
    ({ names }) => sameNames(Role.toNames(Role.fromUnsafe(names, "resolver"), "resolver"), names)
  )

  it("refuses role names outside the target's table", () => {
    const cases = [
      [Role.from(["setAddr"] as never, "registry"), "InvalidRoles"],
      [Role.from(["registrar"] as never, "resolver"), "InvalidRoles"],
      [Role.from(["setText"] as never), "InvalidRoles"],
      [Role.from(["canName"]), undefined]
    ] as const

    for (const [result, tag] of cases) {
      assert.strictEqual(Result.isFailure(result) ? result.failure.reason._tag : undefined, tag)
    }
  })

  it.prop(
    "holds exactly the roles whose bits a bitmap has set",
    { bitmap: Bitmap, registryNames: RegistryNames, resolverNames: ResolverNames },
    ({ bitmap, registryNames, resolverNames }) => {
      const registry = Role.fromUnsafe(registryNames, "registry")
      const resolver = Role.fromUnsafe(resolverNames, "resolver")

      return Role.has(bitmap, registryNames, "registry") === ((bitmap & registry) === registry)
        && Role.has(resolverNames, "resolver")(bitmap) === ((bitmap & resolver) === resolver)
    }
  )

  it("puts each admin role 128 bits above its role, in both tables", () => {
    for (const target of ["registry", "resolver"] as const) {
      const table: Readonly<Record<string, bigint>> = target === "registry" ? Role.registry : Role.resolver
      for (const [name, bit] of Object.entries(table)) {
        const admin = table[`${name}Admin`]
        if (admin !== undefined) assert.strictEqual(admin, bit << BigInt(128), `${target} ${name}`)
      }
    }

    assert.strictEqual(Role.admin("setResolver"), "setResolverAdmin")
    assert.strictEqual(
      Role.fromUnsafe([Role.admin("setText")], "resolver"),
      Role.fromUnsafe(["setText"], "resolver") << BigInt(128)
    )
  })

  it("gives the names both tables share the same bit in each (D10.2)", () => {
    const shared = Object.keys(Role.registry).filter((name) => name in Role.resolver)

    assert.sameMembers(shared, ["canName", "canNameAdmin", "upgrade", "upgradeAdmin"])
    for (const name of shared) {
      assert.strictEqual(Reflect.get(Role.registry, name), Reflect.get(Role.resolver, name), name)
    }
  })
})
