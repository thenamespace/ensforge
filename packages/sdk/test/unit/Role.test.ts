import { assert, describe, it } from "@effect/vitest"
import { Role } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const RegistryNames = Schema.Array(Schema.Literals(Object.keys(Role.registry) as Array<Role.RegistryName>))
const ResolverNames = Schema.Array(Schema.Literals(Object.keys(Role.resolver) as Array<Role.ResolverName>))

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
})
