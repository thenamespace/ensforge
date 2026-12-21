import { assert, describe, it } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { fromRevert } from "@ensforge/sdk/internal/errors/revert"
import { revertMap } from "@ensforge/sdk/internal/errors/revertMap"
import { type Abi, encodeErrorResult, getAddress, type Hex, toHex } from "viem"
import { packetToBytes } from "viem/ens"

const abi: Abi = Abis.shared.errors
const encode = (errorName: string, args: ReadonlyArray<unknown> = []): Hex =>
  encodeErrorResult({ abi, errorName, args: [...args] })
const stringError = (message: string): Hex =>
  encodeErrorResult({
    abi: [{ type: "error", name: "Error", inputs: [{ type: "string", name: "message" }] }],
    errorName: "Error",
    args: [message]
  })

const resolver = "0x00000000000000000000000000000000000000aa"
const registry = "0x00000000000000000000000000000000000000bb"

describe("fromRevert", () => {
  it("maps only errors ENS contracts declare", () => {
    const declared = new Set(abi.flatMap((item) => item.type === "error" ? [item.name] : []))

    assert.deepStrictEqual(Object.keys(revertMap).filter((name) => !declared.has(name)), [])
  })

  it("names the roles an account lacks on a registry", () => {
    const data = encode("EACUnauthorizedAccountRoles", [
      7n,
      Roles.registry.setResolver | Roles.registry.renew,
      resolver
    ])

    const error = fromRevert({ data }, { contractKind: "registry" }, { operation: "Name.setResolver" })

    assert.strictEqual(error._tag, "AuthorizationError")
    assert.deepInclude(error.reason, { _tag: "MissingRoles", resource: 7n })
    assert.sameMembers([...Reflect.get(error.reason, "roleNames")], ["renew", "setResolver"])
    assert.strictEqual(error.operation, "Name.setResolver")
  })

  it("unwraps a resolver's revert inside ResolverError and ResolutionError", () => {
    const inner = encode("UnsupportedResolverProfile", ["0x59d1d43c"])
    const wrapped = encode("ResolutionError", [registry, encode("ResolverError", [inner])])

    const error = fromRevert({ data: wrapped }, {}, {})

    assert.strictEqual(error._tag, "ResolverError")
    assert.deepInclude(error.reason, { _tag: "ResolverProfileUnsupported", selector: "0x59d1d43c" })
  })

  it("reads a resolver reverting without data as a profile it lacks", () => {
    const error = fromRevert({ data: encode("ResolverError", ["0x"]) }, {}, {})

    assert.strictEqual(error.reason._tag, "ResolverProfileUnsupported")
  })

  it("unwraps NameWrapper's WrappedError message and maps ENSv1 require messages", () => {
    const wrapped = fromRevert(
      { data: stringError(`WrappedError::${encode("OperationProhibited", [registry.padEnd(66, "0")])}`) },
      {},
      {}
    )
    const required = fromRevert({ data: stringError("ERC721: caller is not token owner or approved") }, {}, {})

    assert.strictEqual(wrapped.reason._tag, "FuseBurned")
    assert.strictEqual(required.reason._tag, "NotOwner")
  })

  it("decodes the DNS-encoded name a resolver was not found for", () => {
    const error = fromRevert({ data: encode("ResolverNotFound", [toHex(packetToBytes("sub.nick.eth"))]) }, {}, {})

    assert.deepInclude(error.reason, { _tag: "ResolverNotFound", ensName: "sub.nick.eth" })
  })

  it("reads a resolver address without code as a resolver that is not deployed", () => {
    const error = fromRevert(
      { data: encode("ResolverNotContract", [toHex(packetToBytes("nick.eth")), resolver]) },
      {},
      {}
    )

    assert.deepInclude(error.reason, { _tag: "ResolverNotDeployed", resolver: getAddress(resolver) })
  })

  it("tells the two signatures of an overloaded error apart", () => {
    const claim = fromRevert({ data: encode("SignatureExpired") }, {}, {})
    const rrsig = fromRevert({ data: encode("SignatureExpired", [1, 2]) }, {}, {})

    assert.strictEqual(claim.reason._tag, "SignatureExpired")
    assert.strictEqual(rrsig.reason._tag, "DnssecProofFailed")
  })

  it("reads a rejected signature in a resolver's answer as the gateway's fault", () => {
    const error = fromRevert({ data: encode("InvalidSignature") }, { functionName: "resolveWithProof" }, {})

    assert.strictEqual(error._tag, "GatewayError")
    assert.strictEqual(error.reason._tag, "GatewayResponseInvalid")
  })

  it("tells a lookup from the called contract (CCIP-Read off) from one no client may follow", () => {
    const lookup = (sender: Hex) => encode("OffchainLookup", [sender, [], "0x", "0x12345678", "0x"])

    const disabled = fromRevert({ data: lookup(resolver) }, { contract: resolver }, {})
    const foreign = fromRevert({ data: lookup(registry) }, { contract: resolver }, {})

    assert.strictEqual(disabled.reason._tag, "CcipReadDisabled")
    assert.deepInclude(foreign.reason, { _tag: "OffchainLookupInvalid", sender: registry })
  })

  it("reads the VerifiableFactory's InitializationFailed as an unverified HCA only during an HCA deploy (D5)", () => {
    const data = encode("InitializationFailed")

    const deploy = fromRevert({ data }, { contractKind: "hca" }, { operation: "Hca.deploy" })
    const other = fromRevert({ data }, { contractKind: "resolver" }, { operation: "Resolver.deploy" })

    assert.strictEqual(deploy._tag, "HcaError")
    assert.deepInclude(deploy.reason, { _tag: "HcaNotVerified", code: "HCA_NOT_VERIFIED" })
    assert.strictEqual(other._tag, "ChainError")
    assert.deepInclude(other.reason, { _tag: "ContractReverted", errorName: "InitializationFailed" })
  })

  it("maps the HCA contracts' refusals to their families", () => {
    const tags = [
      encode("HCAImplementationNotApproved", [resolver]),
      encode("UnexpectedHCAImplementation", [resolver, registry]),
      encode("HCAOwnerUnavailable", [resolver]),
      encode("CallerNotOwner")
    ].map((data) => {
      const error = fromRevert({ data }, { contractKind: "hca" }, { chainId: 1 })

      return [error._tag, error.reason._tag]
    })

    assert.deepStrictEqual(tags, [
      ["HcaError", "HcaUnavailable"],
      ["HcaError", "HcaNotVerified"],
      ["HcaError", "HcaNotVerified"],
      ["AuthorizationError", "NotOwner"]
    ])
  })

  it("keeps the data of a revert no ENS contract declares", () => {
    const data = "0xdeadbeef01"

    const error = fromRevert({ data }, {}, {})

    assert.strictEqual(error._tag, "ChainError")
    assert.deepInclude(error.reason, { _tag: "ContractReverted", errorName: undefined, data })
  })

  it("stops unwrapping at a bounded depth", () => {
    let data = encode("NameNotAvailable", ["nick"])
    for (let depth = 0; depth < 12; depth++) data = encode("ResolverError", [data])

    const error = fromRevert({ data }, {}, {})

    assert.deepInclude(error.reason, { _tag: "ContractReverted", errorName: "ResolverError" })
  })
})
