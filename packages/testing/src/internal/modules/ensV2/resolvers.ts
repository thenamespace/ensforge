import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, maxUint64, zeroAddress } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import { dnsTlds } from "../ensV1/dns.ts"
import type { ensV1 } from "../ensV1/module.ts"
import { build, type Network } from "./builds.ts"
import { deploymentRoles } from "./roles.ts"

/**
 * The resolvers ENSv2 names point at: ENSv1's `.eth` and reverse names through `ENSV2Resolver` and `ENSV1Resolver`,
 * and DNS names through the TXT, alias and TLD resolvers. The DNS TLDs are reserved on the root registry with the
 * current TLD resolver, as on mainnet, and the temporary DNS registrar can claim them for the name owner.
 */
export const deployResolvers = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  { contractNamer, network, rootRegistry, v1 }: {
    readonly network: Network
    readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer>
    readonly rootRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly v1: SetupModule.Outputs<[typeof ensV1.ref]>["ensV1"]
  }
) {
  const deployer = ctx.accounts.deployer.address
  const gateways = v1.batchGatewayProvider.address

  const ensV1Resolver = yield* Artifact.deploy(ctx, {
    label: "v2.ensV1Resolver",
    name: build(network, "v2/ENSV1Resolver"),
    abi: Abis.v2.ensV1Resolver,
    args: [gateways, contractNamer.address, v1.registry.address]
  })
  yield* ctx.write(rootRegistry, "register", [
    "reverse",
    deployer,
    zeroAddress,
    ensV1Resolver.address,
    Roles.enhancedAccessControl.allRoles,
    maxUint64
  ])

  // ENSv1 `.eth` names resolve through ENSv2 from here on; `eth` itself falls back to the owned resolver.
  const ensV2Resolver = yield* Artifact.deploy(ctx, {
    label: "v2.ensV2Resolver",
    name: build(network, "v2/ENSV2Resolver"),
    abi: Abis.v2.ensV2Resolver,
    args: [gateways, contractNamer.address, rootRegistry.address, v1.ethResolver.address]
  })
  yield* ctx.send({
    account: Accounts.owner,
    to: v1.registrarSecurityController.address,
    data: encodeFunctionData({
      abi: v1.registrarSecurityController.abi,
      functionName: "setRegistrarResolver",
      args: [ensV2Resolver.address]
    })
  })

  const dnsTxtResolver = yield* Artifact.deploy(ctx, {
    label: "v2.dnsTxtResolver",
    name: build(network, "v2/DNSTXTResolver"),
    abi: Abis.v2.dnsTxtResolver,
    args: [contractNamer.address]
  })
  const dnsAliasResolver = yield* Artifact.deploy(ctx, {
    label: "v2.dnsAliasResolver",
    name: build(network, "v2/DNSAliasResolver"),
    abi: Abis.v2.dnsAliasResolver,
    args: [rootRegistry.address, gateways, contractNamer.address]
  })
  const dnssecGatewayProvider = yield* Artifact.deploy(ctx, {
    label: "v2.dnssecGatewayProvider",
    name: build(network, "v2/DNSSECGatewayProvider"),
    abi: Abis.v2.dnssecGatewayProvider,
    args: [Accounts.owner.address, ["https://dnssec-oracle.ens.domains/"]]
  })

  const tldResolverArgs = (dnssecOracle: Address) =>
    [
      v1.registry.address,
      rootRegistry.address,
      dnssecOracle,
      dnssecGatewayProvider.address,
      gateways,
      contractNamer.address
    ] as const
  const dnsTldResolver = yield* Artifact.deploy(ctx, {
    label: "v2.dnsTldResolver",
    name: build(network, "v2/DNSTLDResolver"),
    abi: Abis.v2.dnsTldResolver,
    args: tldResolverArgs(v1.dnssecOracle.address)
  })
  // Mainnet's first TLD resolver, on the DNSSEC oracle of its time. No TLD names it any more.
  const legacyDnsTldResolver = network === "sepolia" ? null : yield* Artifact.deploy(ctx, {
    label: "v2.legacyDnsTldResolver",
    name: build(network, "v2/DNSTLDResolverOriginal"),
    abi: Abis.v2.dnsTldResolver,
    args: tldResolverArgs((v1.previousDns?.oracle ?? v1.dnssecOracle).address)
  })

  const rootBatchRegistrar = yield* Artifact.deploy(ctx, {
    label: "v2.rootBatchRegistrar",
    name: build(network, "v2/RootBatchRegistrar"),
    abi: Abis.v2.batchRegistrar,
    args: [rootRegistry.address, deployer]
  })
  yield* ctx.write(rootRegistry, "grantRootRoles", [deploymentRoles.batchRegistrar, rootBatchRegistrar.address])
  yield* ctx.write(rootBatchRegistrar, "batchRegister", [
    zeroAddress,
    dnsTldResolver.address,
    [...dnsTlds],
    Arr.map(dnsTlds, () => maxUint64)
  ])
  yield* ctx.write(rootRegistry, "revokeRootRoles", [deploymentRoles.batchRegistrar, rootBatchRegistrar.address])

  const temporaryDnsRegistrar = yield* Artifact.deploy(ctx, {
    label: "v2.temporaryDnsRegistrar",
    name: build(network, "v2/TemporaryDNSRegistrar"),
    abi: Abis.v2.temporaryDnsRegistrar,
    args: [
      Accounts.owner.address,
      rootRegistry.address,
      Accounts.nameOwner.address,
      v1.publicSuffixList.address,
      dnsTldResolver.address
    ]
  })
  yield* ctx.write(rootRegistry, "grantRootRoles", [
    deploymentRoles.temporaryDnsRegistrar,
    temporaryDnsRegistrar.address
  ])

  return {
    ensV1Resolver,
    ensV2Resolver,
    dnsTxtResolver,
    dnsAliasResolver,
    dnssecGatewayProvider,
    dnsTldResolver,
    legacyDnsTldResolver,
    rootBatchRegistrar,
    temporaryDnsRegistrar
  }
})
