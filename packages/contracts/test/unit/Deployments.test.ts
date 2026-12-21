import { assert, describe, it } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { getAddress, isAddress } from "viem"

// Feeds malformed profiles on purpose: `issues` checks values the types already rule out.
const issuesOf = (profile: unknown): ReadonlyArray<string> => Deployments.issues(profile as Deployments.Profile)

// Every address among the leaves of a nested record.
const addressesOf = (value: unknown): Array<string> => {
  if (typeof value === "string") return isAddress(value) ? [value] : []
  if (typeof value !== "object" || value === null) return []

  return Object.values(value).flatMap(addressesOf)
}

describe("Deployments built-in profiles", () => {
  const profiles = Deployments.list().map((profile) => [profile.name, profile] as const)

  it.each(profiles)("%s has no issues and is what get returns", (_, profile) => {
    assert.deepStrictEqual(Deployments.issues(profile), [])
    assert.strictEqual(Deployments.get({ chainId: profile.chainId }), profile)
  })

  it.each(profiles)("%s writes every address checksummed", (_, profile) => {
    const addresses = addressesOf(profile)

    assert.isAbove(addresses.length, 0)
    for (const address of addresses) assert.strictEqual(address, getAddress(address))
  })

  // Within one group each role has its own contract. The shared EntryPoint and the public Universal Resolver proxy
  // repeat only across groups.
  it.each(profiles)("%s has one address per role within each group", (_, { v1, v2 }) => {
    for (const group of [v1?.contracts, v2?.contracts, v2?.migration, v2?.hca, v2?.dns]) {
      const addresses = Object.values(group ?? {}).map((address: string) => address.toLowerCase())
      assert.strictEqual(new Set(addresses).size, addresses.length)
    }
  })

  // HcaSession picks the EIP-712 domain of a session approval from this capability.
  it("signs HCA sessions under the ENS HCA domain on Sepolia and Rhinestone's on mainnet", () => {
    assert.strictEqual(Deployments.sepolia.v2.capabilities.hcaSessionDomain, "hca")
    assert.strictEqual(Deployments.mainnet.v2.capabilities.hcaSessionDomain, "smart-session")
  })

  it("has no profile for other chains", () => {
    assert.isUndefined(Deployments.get({ chainId: 31337 }))
  })
})

describe("Deployments.issues", () => {
  const { v1, v2 } = Deployments.sepolia
  const valid = { name: "devnet", chainId: 31337 }
  const devV1 = { ...v1, chainId: 31337 }
  const devV2 = { ...v2, chainId: 31337 }

  it.each([
    ["an empty name", { ...valid, name: "", v2: devV2 }, ["name must be a non-empty string"]],
    ["a zero chain id", { name: "x", chainId: 0 }, [
      "chainId must be a positive integer",
      "at least one of v1 and v2 is required"
    ]],
    ["a fractional chain id", { ...valid, chainId: 1.5, v2: { ...v2, chainId: 1.5 } }, [
      "chainId must be a positive integer"
    ]],
    ["no deployment", valid, ["at least one of v1 and v2 is required"]],
    ["a mismatched chain id", { ...valid, v2 }, ["v2.chainId must equal the profile chainId 31337"]],
    ["a wrong protocol", { ...valid, v1: { ...devV1, protocol: "v2" } }, ["v1.protocol must be \"v1\""]],
    ["an unknown status", { ...valid, v2: { ...devV2, status: "live" } }, ["v2.status must be active, beta or legacy"]],
    ["an empty id", { ...valid, v1: { ...devV1, id: "" } }, ["v1.id must be a non-empty string"]],
    ["a missing contract", { ...valid, v2: { ...devV2, contracts: { ...v2.contracts, ethRegistry: undefined } } }, [
      "v2.contracts.ethRegistry is required"
    ]],
    ["a malformed address", { ...valid, v1: { ...devV1, contracts: { ...v1.contracts, registry: "0x1234" } } }, [
      "v1.contracts.registry must be a 0x-prefixed 20-byte address"
    ]],
    ["an unknown contract", { ...valid, v2: { ...devV2, hca: { ...v2.hca, bundler: v2.hca.entryPoint } } }, [
      "v2.hca.bundler is not a known contract"
    ]],
    ["a non-object group", { ...valid, v2: { ...devV2, migration: null } }, ["v2.migration must be an object"]],
    ["malformed legacy resolvers", { ...valid, v1: { ...devV1, legacyPublicResolvers: ["nope"] } }, [
      "v1.legacyPublicResolvers must be an array of 0x-prefixed 20-byte addresses"
    ]],
    ["malformed extended DNS resolvers", { ...valid, v1: { ...devV1, extendedDnsResolvers: "0x1234" } }, [
      "v1.extendedDnsResolvers must be an array of 0x-prefixed 20-byte addresses"
    ]],
    [
      "an earlier implementation without its verdict",
      { ...valid, v2: { ...devV2, earlierImplementations: { userRegistry: [{ address: v2.contracts.labelStore }] } } },
      ["v2.earlierImplementations.userRegistry must be an array of { address, acceptsAnyUpgrade }"]
    ],
    [
      "a factory without its proxy logic",
      {
        ...valid,
        v2: {
          ...devV2,
          verifiableFactories: {
            ...v2.verifiableFactories,
            userRegistries: { address: v2.contracts.verifiableFactory }
          }
        }
      },
      ["v2.verifiableFactories.userRegistries.proxyLogic is required"]
    ],
    [
      "a missing factory consumer",
      { ...valid, v2: { ...devV2, verifiableFactories: { ...v2.verifiableFactories, wrapperRegistry: undefined } } },
      ["v2.verifiableFactories.wrapperRegistry is required"]
    ],
    ["no capabilities", { ...valid, v2: { ...devV2, capabilities: undefined } }, ["v2.capabilities is required"]],
    [
      "an unknown capability value",
      { ...valid, v2: { ...devV2, capabilities: { ...v2.capabilities, hcaSessionDomain: "rhinestone" } } },
      ["v2.capabilities.hcaSessionDomain must be one of \"smart-session\", \"hca\""]
    ],
    [
      "a missing capability",
      { ...valid, v2: { ...devV2, capabilities: { ...v2.capabilities, hcaContractOwners: undefined } } },
      ["v2.capabilities.hcaContractOwners must be one of true, false"]
    ]
  ])("reports %s", (_, profile, expected) => {
    assert.deepStrictEqual(issuesOf(profile), expected)
  })

  it("allows the optional groups to be left out", () => {
    const { dns: _dns, hca: _hca, paymentTokens: _paymentTokens, ...core } = devV2
    assert.deepStrictEqual(issuesOf({ ...valid, v2: core }), [])
  })

  it("reports every problem at once", () => {
    const issues = issuesOf({
      ...valid,
      v1: { ...devV1, contracts: { ...v1.contracts, registry: "0x1234", nameWrapper: undefined } },
      v2: { ...devV2, status: "live" }
    })

    assert.deepStrictEqual(issues, [
      "v1.contracts.nameWrapper is required",
      "v1.contracts.registry must be a 0x-prefixed 20-byte address",
      "v2.status must be active, beta or legacy"
    ])
  })

  it("checks the namespaces of a profile", () => {
    const { basenames } = Deployments.namespaces
    const profile = { ...valid, v1: devV1 }

    assert.deepStrictEqual(
      issuesOf({ ...profile, namespaces: { basenames: { ...basenames.mainnet, ensChainId: 31337 } } }),
      []
    )
    assert.deepStrictEqual(
      issuesOf({
        ...profile,
        namespaces: {
          basenames: { ...basenames.mainnet, contracts: { ...basenames.mainnet.contracts, registry: "0x1234" } },
          ens: {}
        }
      }),
      [
        "namespaces.basenames.ensChainId must equal the profile chainId 31337",
        "namespaces.basenames.contracts.registry must be a 0x-prefixed 20-byte address",
        "namespaces.ens is not a known namespace"
      ]
    )
  })
})

describe("Deployments.defineUnsafe", () => {
  const devV2 = { ...Deployments.sepolia.v2, chainId: 31337 }

  it("returns a valid profile unchanged", () => {
    const profile = { name: "devnet", chainId: 31337, v2: devV2 }
    assert.strictEqual(Deployments.defineUnsafe(profile), profile)
  })

  it("throws an InvalidProfileError with the problems issues reports", () => {
    const profile = { name: "devnet", chainId: 31337, v2: { ...devV2, status: "live" as const } }
    let thrown: unknown
    try {
      Deployments.defineUnsafe(profile as unknown as Deployments.Profile)
    } catch (error) {
      thrown = error
    }

    assert.isTrue(Deployments.isInvalidProfileError(thrown))
    const error = thrown as Deployments.InvalidProfileError
    assert.strictEqual(error._tag, "InvalidProfileError")
    assert.deepStrictEqual(error.issues, issuesOf(profile))
    assert.strictEqual(error.message, "Invalid ENS deployment profile:\n- v2.status must be active, beta or legacy")
  })
})

describe("Deployments.namespaces", () => {
  const families = Object.entries(Deployments.namespaces)

  it.each(families)("%s writes every address checksummed", (_, family) => {
    const addresses = addressesOf(family)

    assert.isAbove(addresses.length, 0)
    for (const address of addresses) assert.strictEqual(address, getAddress(address))
  })

  it.each(families)("%s resolves through mainnet, and its testnet through Sepolia", (id, family) => {
    assert.strictEqual(family.id, id)
    assert.strictEqual(family.mainnet.ensChainId, 1)
    if ("testnet" in family) assert.strictEqual(family.testnet.ensChainId, 11155111)
  })

  it("finds the namespace of a parent's ENS resolver in a profile", () => {
    const { basenames, celonames, durin, linea, namespace } = Deployments.namespaces
    const { mainnet, sepolia } = Deployments

    assert.strictEqual(
      Deployments.namespaceOf({ profile: mainnet, resolver: basenames.mainnet.l1Resolver }),
      "basenames"
    )
    assert.strictEqual(
      Deployments.namespaceOf({ profile: sepolia, resolver: linea.testnet.l1Resolver.toLowerCase() }),
      "linea"
    )
    assert.strictEqual(
      Deployments.namespaceOf({ profile: mainnet, resolver: celonames.mainnet.l1Resolver }),
      "celonames"
    )
    // Durin uses one resolver address on both networks.
    assert.strictEqual(Deployments.namespaceOf({ profile: sepolia, resolver: durin.mainnet.l1Resolver }), "durin")
    assert.strictEqual(
      Deployments.namespaceOf({ profile: mainnet, resolver: namespace.mainnet.hybridResolvers.v2 }),
      "namespace"
    )
  })

  it("finds nothing for resolvers the profile does not list", () => {
    const resolver = Deployments.namespaces.basenames.mainnet.l1Resolver

    assert.isUndefined(Deployments.namespaceOf({ profile: Deployments.sepolia, resolver }))
    assert.isUndefined(
      Deployments.namespaceOf({
        profile: Deployments.mainnet,
        resolver: Deployments.mainnet.v1.contracts.publicResolver
      })
    )
    assert.isUndefined(
      Deployments.namespaceOf({ profile: { name: "devnet", chainId: 31337, v1: Deployments.mainnet.v1 }, resolver })
    )
  })
})

describe("Deployments.offchainProviders", () => {
  const providers = Object.entries(Deployments.offchainProviders)

  it.each(providers)("%s is well-formed", (id, provider) => {
    assert.strictEqual(provider.id, id)
    assert.isAbove(provider.resolvers.length, 0)
    assert.isAbove(provider.gateways.length, 0)
    for (const address of provider.resolvers) assert.strictEqual(address, getAddress(address))
    for (const gateway of provider.gateways) assert.isTrue(gateway.startsWith("https://"))
  })

  it("gives each resolver one provider", () => {
    const resolvers = providers.flatMap(([, provider]) => provider.resolvers.map((address) => address.toLowerCase()))
    assert.strictEqual(new Set(resolvers).size, resolvers.length)
  })

  it("finds the provider of a resolver on its ENS chain only", () => {
    const resolver = "0x1934fc75ad10d7eed51dc7a92773cac96a06be56"

    assert.strictEqual(Deployments.offchainProvider({ chainId: 1, resolver }), Deployments.offchainProviders.coinbase)
    assert.isUndefined(Deployments.offchainProvider({ chainId: 11155111, resolver }))
  })
})

describe("Deployments.l2ReverseRegistrars", () => {
  it("lists the mainnet and testnet L2s together", () => {
    assert.deepStrictEqual(Deployments.l2ReverseRegistrars, {
      ...Deployments.mainnetL2ReverseRegistrars,
      ...Deployments.testnetL2ReverseRegistrars
    })
  })
})

describe("Deployments.describe", () => {
  it.each([
    ["an ENSv2 entry point", "0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2", {
      protocol: "v2",
      deployment: "mainnet-v2",
      group: "contracts",
      contract: "ethRegistry"
    }],
    ["the Universal Resolver proxy both versions share, as ENSv2's", "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe", {
      protocol: "v2",
      deployment: "mainnet-v2",
      group: "contracts",
      contract: "universalResolver"
    }],
    [
      "the VerifiableFactory by its entry-point key, not its factory table",
      "0x77510ba162dfea3d8989e3f0928a691b345730d2",
      {
        protocol: "v2",
        deployment: "mainnet-v2",
        group: "contracts",
        contract: "verifiableFactory"
      }
    ],
    ["a factory's proxy logic", "0x8E77da0dAb32EfCc1C75e0Bd0e17680EBe0b1414", {
      protocol: "v2",
      deployment: "mainnet-v2",
      group: "verifiableFactories",
      contract: "resolvers.proxyLogic"
    }],
    ["an earlier implementation by its role", "0xFAA23592ACA10A6d8875b18eA86954e8EB6d8d72", {
      protocol: "v2",
      deployment: "mainnet-v2",
      group: "earlierImplementations",
      contract: "userRegistry"
    }],
    ["a legacy public resolver as a public resolver", "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63", {
      protocol: "v1",
      deployment: "mainnet-v1",
      group: "legacyPublicResolvers",
      contract: "publicResolver"
    }],
    ["an ENSv1 contract, ignoring case", "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e", {
      protocol: "v1",
      deployment: "mainnet-v1",
      group: "contracts",
      contract: "registry"
    }]
  ])("describes %s", (_, address, expected) => {
    assert.deepStrictEqual(Deployments.describe({ chainId: 1, address }), expected)
  })

  it("describes nothing for an unknown address or a chain without a profile", () => {
    const registry = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e"

    assert.isNull(Deployments.describe({ chainId: 1, address: "0x0000000000000000000000000000000000000001" }))
    assert.isNull(Deployments.describe({ chainId: 31337, address: registry }))
  })

  it("describes against a custom profile", () => {
    const fork = { ...Deployments.mainnet, chainId: 31337 }

    assert.strictEqual(
      Deployments.describe({ profile: fork, address: "0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2" })?.contract,
      "ethRegistry"
    )
  })
})
