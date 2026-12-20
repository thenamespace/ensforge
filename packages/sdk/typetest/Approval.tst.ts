import type { Ensforge } from "@ensforge/sdk"
import { Approval } from "@ensforge/sdk"
import { Approval as EffectApproval } from "@ensforge/sdk/effect"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const ens: Ensforge.Ensforge
declare const owner: Address
declare const operator: Address

describe("Approval.getOperator", () => {
  it("takes exactly one of a contract and a name", () => {
    expect(Approval.getOperator).type.toBeCallableWith(ens, { owner, operator, contract: "wrapper" })
    expect(Approval.getOperator).type.toBeCallableWith(ens, { owner, operator, contract: operator })
    expect(Approval.getOperator).type.toBeCallableWith(ens, { owner, operator, name: "nick.eth" })
    expect(Approval.getOperator).type.not.toBeCallableWith(ens, { owner, operator, contract: "wrapper", name: "x.eth" })
    expect(Approval.getOperator).type.not.toBeCallableWith(ens, { owner, operator })
    expect(Approval.getOperator).type.not.toBeCallableWith(ens, { owner, operator, contract: "resolver" })
    expect(EffectApproval.getOperator).type.not.toBeCallableWith({ owner, operator })
  })
})

describe("Approval.setOperator", () => {
  it("takes exactly one of a contract and a name", () => {
    expect(Approval.setOperator).type.toBeCallableWith({ operator, approved: true, name: "nick.eth" })
    expect(Approval.setOperator).type.not.toBeCallableWith({ operator, approved: true })
    expect(Approval.setOperator).type.not.toBeCallableWith({
      operator,
      approved: true,
      name: "nick.eth",
      contract: "registry"
    })
  })
})
