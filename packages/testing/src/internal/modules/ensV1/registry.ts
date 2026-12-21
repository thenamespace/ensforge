import * as Abis from "@ensforge/contracts/Abis"
import type { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type Address, labelhash, namehash, numberToHex, pad, zeroHash } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"

/**
 * The registries and the root, with the older generations mainnet still runs: the 2017 registry, its resolvers and
 * reverse registrar, the 2020 reverse registrar, then the current registry with its fallback, the root and the
 * current reverse registrar. `owner` (the DAO) ends up owning the root and the reverse names.
 */
export const deployRegistry = Effect.fnUntraced(function*(ctx: SetupModule.Context<unknown>) {
  const owner = { account: Accounts.owner }
  // Placed code has no storage: each copied contract gets the registry and resolver slots it has on mainnet.
  const setSlot = (address: Address, slot: bigint, value: Address) =>
    Effect.tryPromise(() =>
      ctx.client.setStorageAt({ address, index: numberToHex(slot, { size: 32 }), value: pad(value) })
    )

  // The registry ENS replaced in 2020 (mainnet's LLL code): names on it stay readable through the fallback, and the
  // oldest resolvers and reverse registrar still authorize against it. It keeps a node's owner at `node + 0x20`.
  const legacyRegistry = yield* Artifact.place(ctx, {
    label: "v1.legacyRegistry",
    name: "legacy/ENSRegistryOld",
    abi: Abis.v1.ensRegistry
  })
  yield* setSlot(legacyRegistry.address, BigInt("32"), Accounts.owner.address)

  const defaultReverseResolver2017 = yield* Artifact.place(ctx, {
    label: "v1.defaultReverseResolver2017",
    name: "legacy/DefaultReverseResolver2017",
    abi: Abis.v1.publicResolver
  })
  yield* setSlot(defaultReverseResolver2017.address, BigInt("0"), legacyRegistry.address)
  const reverseRegistrar2017 = yield* Artifact.place(ctx, {
    label: "v1.reverseRegistrar2017",
    name: "legacy/ReverseRegistrar2017",
    abi: Abis.v1.reverseRegistrar
  })
  yield* setSlot(reverseRegistrar2017.address, BigInt("0"), legacyRegistry.address)
  yield* setSlot(reverseRegistrar2017.address, BigInt("1"), defaultReverseResolver2017.address)
  yield* ctx.write(legacyRegistry, "setSubnodeOwner", [zeroHash, labelhash("reverse"), Accounts.owner.address], owner)
  yield* ctx.write(
    legacyRegistry,
    "setSubnodeOwner",
    [namehash("reverse"), labelhash("addr"), reverseRegistrar2017.address],
    owner
  )

  // Bound to the old registry: their records stay readable, and only old-registry owners can write them.
  const publicResolvers2017To2019 = []
  for (const [year, slot] of [[2017, BigInt("0")], [2018, BigInt("0")], [2019, BigInt("7")]] as const) {
    const resolver = yield* Artifact.place(ctx, {
      label: `v1.publicResolver${year}`,
      name: `legacy/PublicResolver${year}`,
      abi: Abis.v1.publicResolver
    })
    yield* setSlot(resolver.address, slot, legacyRegistry.address)
    publicResolvers2017To2019.push(resolver)
  }

  const registry = yield* Artifact.deploy(ctx, {
    label: "v1.registry",
    name: "v1/ENSRegistryWithFallback",
    abi: Abis.v1.ensRegistry,
    args: [legacyRegistry.address],
    salt: "none"
  })

  // The 2020 resolvers keep their registry at slot 10.
  const publicResolvers2020 = []
  for (const month of ["Jan", "Feb"] as const) {
    const resolver = yield* Artifact.place(ctx, {
      label: `v1.publicResolver2020${month}`,
      name: `legacy/PublicResolver2020${month}`,
      abi: Abis.v1.publicResolver
    })
    yield* setSlot(resolver.address, BigInt("10"), registry.address)
    publicResolvers2020.push(resolver)
  }

  const root = yield* Artifact.deploy(ctx, {
    label: "v1.root",
    name: "v1/Root",
    abi: Abis.v1.root,
    args: [registry.address],
    salt: "none"
  })
  const rootSecurityController = yield* Artifact.deploy(ctx, {
    label: "v1.rootSecurityController",
    name: "v1/RootSecurityController",
    args: [root.address],
    salt: "none"
  })
  yield* ctx.write(rootSecurityController, "transferOwnership", [Accounts.owner.address])
  yield* ctx.write(registry, "setOwner", [zeroHash, root.address])
  yield* ctx.write(root, "transferOwnership", [Accounts.owner.address])
  yield* ctx.write(root, "setController", [Accounts.owner.address, true], owner)
  yield* ctx.write(root, "setController", [rootSecurityController.address, true], owner)

  // As on mainnet, the 2020 reverse registrar owns `addr.reverse` first: the current one's constructor claims its
  // own reverse name from it. It goes before the contracts whose constructors claim theirs.
  const reverseRegistrar2020 = yield* Artifact.place(ctx, {
    label: "v1.reverseRegistrar2020",
    name: "legacy/ReverseRegistrar2020",
    abi: Abis.v1.reverseRegistrar
  })
  const defaultReverseResolver2020 = yield* Artifact.place(ctx, {
    label: "v1.defaultReverseResolver2020",
    name: "legacy/DefaultReverseResolver2020",
    abi: Abis.v1.publicResolver
  })
  yield* setSlot(defaultReverseResolver2020.address, BigInt("0"), registry.address)
  yield* setSlot(reverseRegistrar2020.address, BigInt("0"), registry.address)
  yield* setSlot(reverseRegistrar2020.address, BigInt("1"), defaultReverseResolver2020.address)
  yield* ctx.write(root, "setSubnodeOwner", [labelhash("reverse"), Accounts.owner.address], owner)
  yield* ctx.write(
    registry,
    "setSubnodeOwner",
    [namehash("reverse"), labelhash("addr"), reverseRegistrar2020.address],
    owner
  )

  const reverseRegistrar = yield* Artifact.deploy(ctx, {
    label: "v1.reverseRegistrar",
    name: "v1/ReverseRegistrar",
    abi: Abis.v1.reverseRegistrar,
    args: [registry.address],
    salt: "none"
  })
  yield* ctx.write(reverseRegistrar, "transferOwnership", [Accounts.owner.address])
  yield* ctx.write(
    registry,
    "setSubnodeOwner",
    [namehash("reverse"), labelhash("addr"), reverseRegistrar.address],
    owner
  )

  return {
    registry,
    root,
    rootSecurityController,
    reverseRegistrar,
    legacy: {
      registry: legacyRegistry,
      reverseRegistrar2017,
      defaultReverseResolver2017,
      publicResolver2017: publicResolvers2017To2019[0]!,
      publicResolver2018: publicResolvers2017To2019[1]!,
      publicResolver2019: publicResolvers2017To2019[2]!,
      publicResolver2020Jan: publicResolvers2020[0]!,
      publicResolver2020Feb: publicResolvers2020[1]!,
      reverseRegistrar2020,
      defaultReverseResolver2020
    }
  }
})
