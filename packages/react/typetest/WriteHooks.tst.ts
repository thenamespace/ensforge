import {
  useAddAgentRegistration,
  useRegister,
  useReplaceRegistry,
  useSetRecords,
  useSetResolver,
  useSetTypedRecords,
  useSignClaim,
  useWrite
} from "@ensforge/react"
import type { PrimaryName, Registration, Registry, Write } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk"
import * as Schema from "effect/Schema"
import { describe, expect, it } from "tstyche"

const write = Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } })

describe("useWrite", () => {
  it("sends write values, alone or merged, and resolves with the send's result", () => {
    const { sendAsync } = useWrite()

    expect(sendAsync).type.toBeCallableWith(write)
    expect(sendAsync).type.toBeCallableWith([write, write])
    expect(sendAsync(write)).type.toBe<Promise<Write.Write.Result<unknown>>>()
  })

  it("rejects plain options", () => {
    expect(useWrite().sendAsync).type.not.toBeCallableWith({ name: "alice.eth" })
  })
})

describe("named write hooks", () => {
  it("take their constructor's options and keep its value", () => {
    expect(useSetRecords().send).type.toBeCallableWith({ name: "alice.eth", texts: { url: "https://alice.xyz" } })
    expect(useSetRecords().send).type.not.toBeCallableWith({ texts: { url: "https://alice.xyz" } })
    const Profile = Records.schema({ texts: { "com.example.level": Schema.FiniteFromString } })
    expect(useSetTypedRecords(Profile).send).type.toBeCallableWith({
      name: "alice.eth",
      records: { texts: { "com.example.level": 3 } }
    })
    expect(useSetTypedRecords(Profile).send).type.not.toBeCallableWith({
      name: "alice.eth",
      records: { texts: { "com.example.level": "3" } }
    })
    expect(useRegister().data).type.toBe<Write.Write.Result<Registration.register.Output> | undefined>()
    expect(useSetResolver().send).type.toBeCallableWith({ name: "alice.eth", resolver: "default", records: "copy" })
    expect(useSetResolver().send).type.not.toBeCallableWith({ name: "alice.eth", resolver: "default", records: "move" })
    expect(useReplaceRegistry().data).type.toBe<Write.Write.Result<Registry.replace.Value> | undefined>()
    expect(useAddAgentRegistration().send).type.toBeCallableWith({
      name: "agent.eth",
      registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
      agentId: BigInt(167)
    })
    expect(useAddAgentRegistration().send).type.not.toBeCallableWith({ name: "agent.eth", agentId: "167" })
  })

  it("resolve a claim signature without a write result", () => {
    expect(useSignClaim().sendAsync({ name: "alice.eth", chainIds: [8453] })).type.toBe<
      Promise<PrimaryName.signClaim.ReturnType>
    >()
  })
})
