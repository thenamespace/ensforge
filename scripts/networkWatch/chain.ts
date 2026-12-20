import { Abis, Deployments } from "@ensforge/contracts"
import * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import * as Effect from "effect/Effect"
import {
  type Address,
  BaseError,
  getAddress,
  isAddress,
  isAddressEqual,
  namehash,
  type PublicClient,
  zeroAddress
} from "viem"

import type { Area, Finding } from "./report.ts"

/** A contract the watch expects code at. */
export interface Located {
  readonly chainId: number
  readonly label: string
  readonly address: Address
}

/** The public client of a chain, or `undefined` when the watch has no RPC for it. */
export type Clients = (chainId: number) => PublicClient | undefined

// The EIP-1967 implementation slot.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/** Every address of a profile's ENSv1 and ENSv2 deployments, labelled with its path. Provenance is not walked. */
export const profileAddresses = (profile: Deployments.Profile): ReadonlyArray<Located> => {
  const found: Array<Located> = []
  const walk = (value: unknown, label: string): void => {
    if (typeof value === "string") {
      if (isAddress(value, { strict: false }) && !isAddressEqual(value, zeroAddress)) {
        found.push({ chainId: profile.chainId, label, address: value })
      }
      return
    }
    if (typeof value !== "object" || value === null) return

    for (const [key, child] of Object.entries(value)) {
      if (key !== "provenance") walk(child, `${label}.${key}`)
    }
  }

  walk(profile.v1, "v1")
  walk(profile.v2, "v2")

  return found
}

/**
 * The contracts of the L2 namespaces, the off-chain providers and the L2 reverse registrars of one network: L1
 * resolvers on Ethereum, the rest on their L2s.
 */
export const namespaceAddresses = (network: "mainnet" | "testnet"): ReadonlyArray<Located> => {
  const { basenames, celonames, durin, linea, namespace } = Deployments.namespaces
  const parents: ReadonlyArray<Deployments.ParentNamespace<{ readonly [name: string]: Address }>> =
    network === "mainnet"
      ? [basenames.mainnet, linea.mainnet, celonames.mainnet]
      : [basenames.testnet, linea.testnet]

  const contracts = (chainId: number, prefix: string, group: { readonly [name: string]: Address }) =>
    Object.entries(group).map(([name, address]) => ({ chainId, label: `${prefix}.${name}`, address }))

  const reverseRegistrars = network === "mainnet"
    ? Deployments.mainnetL2ReverseRegistrars
    : Deployments.testnetL2ReverseRegistrars
  const providers = network === "mainnet" ? Object.values(Deployments.offchainProviders) : []

  const located = [
    ...parents.flatMap((parent) => [
      ...contracts(parent.ensChainId, parent.parent, { l1Resolver: parent.l1Resolver }),
      ...contracts(parent.chainId, parent.parent, parent.contracts)
    ]),
    ...contracts(durin[network].ensChainId, "durin", { l1Resolver: durin[network].l1Resolver }),
    ...durin[network].chainIds.flatMap((chainId) =>
      contracts(chainId, "durin", {
        factory: durin[network].factory,
        registryImplementation: durin[network].registryImplementation
      })
    ),
    ...contracts(namespace[network].ensChainId, "namespace.hybridResolvers", namespace[network].hybridResolvers),
    ...Object.entries(namespace[network].chains).flatMap(([chainId, group]) =>
      contracts(Number(chainId), "namespace", group)
    ),
    ...providers.flatMap((provider) =>
      provider.resolvers.map((address, index) => ({
        chainId: provider.ensChainId,
        label: `offchainProviders.${provider.id}.resolvers[${index}]`,
        address
      }))
    ),
    ...Object.entries(reverseRegistrars).map(([chainId, address]) => ({
      chainId: Number(chainId),
      label: "l2ReverseRegistrar",
      address
    }))
  ]

  // No public RPC reaches Scroll Sepolia any more (its endpoint answers 526).
  return located.filter(({ chainId }) => chainId !== 534351)
}

/**
 * What a failed read reports. viem's full message includes the request URL, which for the Ethereum RPCs is a secret,
 * and the report becomes a public issue: only the short message and the HTTP status are kept.
 */
export const failureMessage = (error: unknown): string => {
  // The short message of an ensforge error carries no request details.
  if (EnsforgeError.isEnsforgeError(error)) return `${error.code}: ${error.shortMessage}`
  if (!(error instanceof BaseError)) return "the read failed"

  const status = "status" in error && typeof error.status === "number" ? ` (HTTP ${error.status})` : ""
  return `${error.shortMessage}${status}`
}

/** One read: a drift finding when `check` returns a message, an unreachable one when the read fails. */
export const read = <A>(
  area: Area,
  label: string,
  run: () => Promise<A>,
  check: (value: A) => string | undefined
): Effect.Effect<ReadonlyArray<Finding>> =>
  Effect.tryPromise(run).pipe(
    Effect.map((value) => {
      const drift = check(value)
      return drift === undefined ? [] : [{ area, kind: "drift" as const, message: `${label}: ${drift}` }]
    }),
    Effect.catch((error) =>
      Effect.succeed([{ area, kind: "unreachable" as const, message: `${label}: ${failureMessage(error.cause)}` }])
    )
  )

const expect = (actual: Address, expected: Address) =>
  isAddressEqual(actual, expected) ? undefined : `is ${actual}, the profile says ${expected}`

/** The code at every contract, read with the client of its chain. */
export const codeFindings = (
  area: Area,
  located: ReadonlyArray<Located>,
  clients: Clients
): Effect.Effect<ReadonlyArray<Finding>> =>
  Effect.forEach(located, ({ address, chainId, label }) => {
    const client = clients(chainId)
    if (client === undefined) {
      return Effect.succeed([{ area, kind: "unreachable" as const, message: `${label}: no RPC for chain ${chainId}` }])
    }

    return read(
      area,
      `${label} (${address} on ${chainId})`,
      () => client.getCode({ address }),
      (code) => code === undefined || code === "0x" ? "has no code" : undefined
    )
  }, { concurrency: 8 }).pipe(Effect.map((results) => results.flat()))

/**
 * The checks of one Ethereum network: code at every profile address, proxy implementations, the controllers ENSv1
 * and ENSv2 rely on, the VerifiableFactory of every consumer, and a resolution through the Universal Resolver.
 */
export const networkFindings = (
  profile: Deployments.Profile & { readonly v1: Deployments.V1; readonly v2: Deployments.V2 },
  client: PublicClient
): Effect.Effect<ReadonlyArray<Finding>> => {
  const { v1, v2 } = profile
  const at = (label: string) => `${profile.name} ${label}`

  const implementation = (address: Address) => () =>
    client.getStorageAt({ address, slot: implementationSlot }).then((word) =>
      getAddress(`0x${(word ?? "0x").slice(-40).padStart(40, "0")}`)
    )

  const proxies = [
    ["v2.contracts.universalResolver", v2.contracts.universalResolver, v2.infrastructure.managedUniversalResolverProxy],
    [
      "v2.infrastructure.managedUniversalResolverProxy",
      v2.infrastructure.managedUniversalResolverProxy,
      v2.implementations.universalResolver
    ],
    ["v2.contracts.contractNamer", v2.contracts.contractNamer, v2.implementations.contractNamer]
  ] as const
  const proxyChecks = proxies.flatMap(([label, proxy, expected]) =>
    proxy === undefined || expected === undefined
      ? []
      : [read("proxies", at(`${label} implementation`), implementation(proxy), (actual) => expect(actual, expected))]
  )

  const registry = (functionName: "owner" | "resolver", label: string, expected: Address) =>
    read(
      "controllers",
      at(`${functionName} of ${label} in the ENSv1 registry`),
      () =>
        client.readContract({
          address: v1.contracts.registry,
          abi: Abis.v1.ensRegistry,
          functionName,
          args: [namehash(label)]
        }),
      (actual) => expect(actual, expected)
    )
  const controllerChecks = [
    read(
      "controllers",
      at("v1 Root controllers(dnsRegistrar)"),
      () =>
        client.readContract({
          address: v1.contracts.root,
          abi: Abis.v1.root,
          functionName: "controllers",
          args: [v1.contracts.dnsRegistrar]
        }),
      (enabled) => enabled ? undefined : "is false"
    ),
    registry("owner", "eth", v1.contracts.baseRegistrar),
    registry("owner", "xyz", v1.contracts.dnsRegistrar),
    registry("owner", "com", v1.contracts.dnsRegistrar),
    // The DNS registrar sets the TLDs it claims to resolve through the off-chain DNS resolver.
    registry("resolver", "com", v1.contracts.offchainDnsResolver),
    ...(v1.contracts.defaultReverseResolver === undefined
      ? []
      : [registry("resolver", "reverse", v1.contracts.defaultReverseResolver)]),
    read(
      "controllers",
      at("v1 BaseRegistrar controllers(ethRenewerV1)"),
      () =>
        client.readContract({
          address: v1.contracts.baseRegistrar,
          abi: Abis.v1.baseRegistrar,
          functionName: "controllers",
          args: [v2.migration.ethRenewerV1]
        }),
      (enabled) => enabled ? undefined : "is false"
    ),
    read(
      "controllers",
      at("v2 RootRegistry subregistry of eth"),
      () =>
        client.readContract({
          address: v2.contracts.rootRegistry,
          abi: Abis.v2.permissionedRegistry,
          functionName: "getSubregistry",
          args: ["eth"]
        }),
      (subregistry) => expect(subregistry, v2.contracts.ethRegistry)
    )
  ]

  const { hcas, resolvers, userRegistries, ...consumers } = v2.verifiableFactories
  const consumerContracts = {
    hcas: v2.hca?.standaloneFactory,
    wrapperRegistry: v2.implementations.wrapperRegistry,
    lockedMigrationController: v2.migration.lockedMigrationController,
    hcaOwnerAndSessionValidator: v2.hca?.ownerAndSessionValidator
  }
  const factoryChecks = [
    ...Object.entries({ hcas, resolvers, userRegistries }).map(([label, factory]) =>
      read(
        "factories",
        at(`v2.verifiableFactories.${label} proxyLogic()`),
        () =>
          client.readContract({ address: factory.address, abi: Abis.v2.verifiableFactory, functionName: "proxyLogic" }),
        (proxyLogic) => expect(proxyLogic, factory.proxyLogic)
      )
    ),
    ...Object.entries({ hcas: hcas.address, ...consumers }).flatMap(([label, factory]) => {
      const consumer = consumerContracts[label as keyof typeof consumerContracts]
      if (consumer === undefined) return []

      return [
        read(
          "factories",
          at(`VERIFIABLE_FACTORY() of the contract behind v2.verifiableFactories.${label}`),
          () =>
            client.readContract({
              address: consumer,
              abi: Abis.v2.lockedMigrationController,
              functionName: "VERIFIABLE_FACTORY"
            }),
          (actual) => expect(actual, factory)
        )
      ]
    })
  ]

  const canary = read(
    "canary",
    at("addr of nick.eth through the Universal Resolver"),
    () => client.getEnsAddress({ name: "nick.eth", universalResolverAddress: v2.contracts.universalResolver }),
    (address) => address === null || isAddressEqual(address, zeroAddress) ? "does not resolve" : undefined
  )

  return Effect.all([
    codeFindings("code", profileAddresses(profile), () => client),
    ...proxyChecks,
    ...controllerChecks,
    ...factoryChecks,
    canary
  ], { concurrency: 4 }).pipe(Effect.map((results) => results.flat()))
}
