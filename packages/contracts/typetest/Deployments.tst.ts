import { Deployments } from "@ensforge/contracts"
import { describe, expect, it } from "tstyche"

describe("Deployments.defineUnsafe", () => {
  it("keeps the profile's literal types", () => {
    const devnet = Deployments.defineUnsafe({ name: "devnet", chainId: 31337, v2: Deployments.sepolia.v2 })

    expect(devnet.chainId).type.toBe<31337>()
    expect(devnet.v2.hca.entryPoint).type.toBe<"0x0000000071727De22E5E9d8BAf0edAc6f37da032">()
  })

  it("rejects an unknown capability value", () => {
    const capabilities = { ...Deployments.sepolia.v2.capabilities, hcaSessionDomain: "rhinestone" } as const

    expect(Deployments.defineUnsafe).type.not.toBeCallableWith({
      name: "devnet",
      chainId: 31337,
      v2: { ...Deployments.sepolia.v2, capabilities }
    })
  })
})
