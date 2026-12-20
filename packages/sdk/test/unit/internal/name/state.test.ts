import { assert, describe, it } from "@effect/vitest"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Fuses from "@ensforge/contracts/Fuses"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import { type NameData, RegistryStatus } from "@ensforge/sdk/internal/name/read"
import { classify, toRegistryState } from "@ensforge/sdk/internal/name/state"
import { type Address, zeroAddress } from "viem"

const deployment = Deployments.mainnet
const wrapperRegistry: Address = "0x0000000000000000000000000000000000000007"
const now = BigInt(1_000_000)

// An emancipated child its holder unwrapped and gave up, under a migrated locked parent: no ENSv1 owner, the
// NameWrapper's fuses still recorded, and no ENSv2 entry in the parent's WrapperRegistry.
const abandoned = (resolver: Address): NameData => ({
  parts: partsOf("abandoned.s-locked.eth"),
  now,
  v1: {
    registry: deployment.v1.contracts.registry,
    registryOwner: zeroAddress,
    resolver: zeroAddress,
    ttl: BigInt(0),
    wrapper: { owner: zeroAddress, fuses: Fuses.nameWrapper.parentCannotControl, expiry: now + BigInt(86_400) },
    registrar: undefined
  },
  v2: {
    registry: wrapperRegistry,
    state: {
      status: RegistryStatus.available,
      expiry: BigInt(0),
      latestOwner: zeroAddress,
      tokenId: BigInt(1),
      resource: BigInt(1)
    },
    resolver,
    subregistry: zeroAddress,
    gracePeriod: undefined
  },
  reachesV1: false
})

const stateOf = (data: NameData) => toRegistryState(data, classify(data, deployment), deployment)

describe("toRegistryState", () => {
  it("reports a subname its parent's WrapperRegistry holds for migration as not available", () => {
    const migratable = stateOf(abandoned(deployment.v2.migration.ensV1Resolver))
    const free = stateOf(abandoned(zeroAddress))

    assert.deepInclude(migratable, { status: "available", available: false })
    assert.deepInclude(free, { status: "available", available: true })
  })
})
