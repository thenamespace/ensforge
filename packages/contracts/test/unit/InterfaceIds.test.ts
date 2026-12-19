import { assert, describe, it } from "@effect/vitest"
import { Abis, InterfaceIds } from "@ensforge/contracts"
import { type Abi, type AbiFunction, parseAbi, toFunctionSelector } from "viem"

const selectors = (abi: Abi): Array<string> =>
  abi.filter((item): item is AbiFunction => item.type === "function").map((item) => toFunctionSelector(item))

// Solidity's `type(I).interfaceId` XORs only the functions `I` declares, so the selectors of the interfaces it
// extends (`interface I is …`) are left out.
const interfaceId = (abi: Abi, parents: ReadonlyArray<Abi> = []): string => {
  const inherited = new Set(parents.flatMap(selectors))
  const id = selectors(abi)
    .filter((selector) => !inherited.has(selector))
    .reduce((xor, selector) => xor ^ Number.parseInt(selector.slice(2), 16), 0)
  return `0x${(id >>> 0).toString(16).padStart(8, "0")}`
}

const v2 = Abis.v2.interfaces

describe("InterfaceIds.registry", () => {
  it.each(
    [
      ["registry", v2.registry, []],
      ["ownedRegistry", v2.ownedRegistry, [v2.registry]],
      ["temporalRegistry", v2.temporalRegistry, [v2.registry]],
      ["tokenizedRegistry", v2.tokenizedRegistry, [v2.ownedRegistry, v2.erc1155Singleton]],
      ["standardRegistry", v2.standardRegistry, [v2.temporalRegistry, v2.tokenizedRegistry]],
      [
        "permissionedRegistry",
        v2.permissionedRegistry,
        [
          v2.standardRegistry,
          v2.enhancedAccessControl,
          v2.contractNamer,
          // IUnsafeTransferable has no ABI of its own.
          parseAbi([
            "function unsafeTransfer(address to, uint256 tokenId, bytes data)",
            "function unsafeBatchTransfer(address to, uint256[] tokenIds, bytes data)"
          ])
        ]
      ],
      ["wrapperRegistry", v2.wrapperRegistry, [v2.permissionedRegistry]]
    ] as const
  )("%s matches its interface ABI", (key, abi, parents) => {
    assert.strictEqual(interfaceId(abi, parents), InterfaceIds.registry[key])
  })
})

describe("InterfaceIds.resolver", () => {
  it("permissionedResolver matches its interface ABI", () => {
    // IRecordResolver has no ABI of its own.
    const recordResolver = parseAbi([
      "function resolve(bytes name, bytes data) view returns (bytes)",
      "function multicall(bytes[] data) returns (bytes[])",
      "function multicallWithNodeCheck(bytes32 nodehash, bytes[] data) returns (bytes[])",
      "function setABI(bytes name, uint256 contentType, bytes data)",
      "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
      "function setContenthash(bytes name, bytes hash)",
      "function setData(bytes name, string key, bytes value)",
      "function setInterface(bytes name, bytes4 interfaceId, address implementer)",
      "function setName(bytes name, string primaryName)",
      "function setText(bytes name, string key, string value)"
    ])

    assert.strictEqual(
      interfaceId(v2.permissionedResolver, [recordResolver, v2.enhancedAccessControl]),
      InterfaceIds.resolver.permissionedResolver
    )
  })

  it.each([
    [InterfaceIds.resolver.permissionedResolverInitializable, "initialize((address,uint256)[],bytes[])"],
    [InterfaceIds.resolver.addressSetter, "setAddress(bytes,uint256,bytes)"],
    [InterfaceIds.wrapperRegistryInitializable.explicit, "initialize(bytes32,address,string,uint256)"],
    [InterfaceIds.wrapperRegistryInitializable.fuseDerived, "initialize(bytes32,address)"],
    [InterfaceIds.erc165, "supportsInterface(bytes4)"]
  ])("%s is the selector of %s", (id, signature) => {
    assert.strictEqual(toFunctionSelector(signature), id)
  })
})

describe("InterfaceIds.resolverProfiles", () => {
  const profiles = Object.entries(InterfaceIds.resolverProfiles)

  it.each(profiles.filter(([profile]) => profile !== "dnsRecord"))("%s matches its ABI", (profile, id) => {
    const abi = (Abis.shared as { readonly [name: string]: Abi })[`${profile}Resolver`]
    assert.isDefined(abi)
    assert.strictEqual(interfaceId(abi), id)
  })

  // The ABI includes DNSResolver's `hasDNSRecords`, which IDNSRecordResolver does not declare.
  it("dnsRecord matches its ABI without hasDNSRecords", () => {
    const hasDnsRecords = parseAbi(["function hasDNSRecords(bytes32 node, bytes32 name) view returns (bool)"])
    assert.strictEqual(
      interfaceId(Abis.shared.dnsRecordResolver, [hasDnsRecords]),
      InterfaceIds.resolverProfiles.dnsRecord
    )
  })
})

// Interfaces without a constant, against the `Interface selector` comments of contracts-v2: a stale interface ABI
// changes the XOR.
describe("interface ABIs match the contracts-v2 selectors", () => {
  it.each(
    [
      ["IAddressSet", v2.addressSet, [], "0x1aedefda"],
      ["IContractName", v2.contractName, [], "0x75d0c0dc"],
      ["IContractNamer", v2.contractNamer, [], "0x6f3ff726"],
      ["IETHRenewer", v2.ethRenewer, [], "0x37e6a567"],
      ["IETHRegistrar", v2.ethRegistrar, [v2.ethRenewer], "0xc1401b80"],
      ["IL2ReverseRegistrar", v2.l2ReverseRegistrar, [], "0xd037477f"],
      ["ILabelStore", v2.labelStore, [], "0x0d48fe93"],
      ["IRegistryURIRenderer", v2.registryUriRenderer, [], "0x6c55e19b"],
      ["IRentPriceOracle", v2.rentPriceOracle, [], "0x480851dc"],
      ["IUniversalSignatureValidator", v2.universalSignatureValidator, [], "0x98ef1ed8"],
      ["IStandaloneHCAOwner", v2.standaloneHcaOwner, [], "0xd70318f2"],
      ["IStandaloneHCAFactory", v2.standaloneHcaFactory, [], "0xb2a3ab4f"]
    ] as const
  )("%s", (_, abi, parents, id) => {
    assert.strictEqual(interfaceId(abi, parents), id)
  })
})
