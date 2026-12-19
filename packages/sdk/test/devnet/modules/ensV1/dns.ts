import { Abis } from "@ensforge/contracts"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { bytesToHex, concatHex, type Hex, numberToHex } from "viem"
import { packetToBytes } from "viem/ens"

import { accounts } from "../../accounts.ts"
import * as Artifact from "../../Artifact.ts"

/**
 * The DNS top-level domains the devnets treat as public suffixes, as contracts-v2's local devnet does.
 *
 * @internal
 */
export const dnsTlds = ["com", "org", "net", "xyz"] as const

// A root DS record (`.` IN DS, TTL 3600) in wire format.
const rootDs = (keyTag: number, algorithm: number, digestType: number, digest: Hex): Hex => {
  const rdata = concatHex([
    numberToHex(keyTag, { size: 2 }),
    numberToHex(algorithm, { size: 1 }),
    numberToHex(digestType, { size: 1 }),
    digest
  ])

  return concatHex([
    "0x00002b0001",
    numberToHex(3600, { size: 4 }),
    numberToHex((rdata.length - 2) / 2, { size: 2 }),
    rdata
  ])
}

// The two root KSKs, as on mainnet, and ens-contracts' test anchor (key tag 1278), which `DummyAlgorithm` (253, 254)
// and `DummyDigest` (253) accept: the devnet gateways sign their own proofs with it.
const anchors = concatHex([
  rootDs(19036, 8, 2, "0x49aac11d7b6f6446702e54a1607371607a1a41855200fd2ce1cdde32f24e8fb5"),
  rootDs(20326, 8, 2, "0xe06d44b80b8f1d39a95c0b0d7c65d08458e880409bbc683457104237c7f8ec8d"),
  rootDs(1278, 253, 253, "0x")
])

/**
 * The DNSSEC oracle and the DNS registrar with its resolvers. Mainnet replaced its oracle, registrar and offchain
 * resolver after ens-contracts v1.7.0 (#583, #585): the new registrar knows the old one as its predecessor, and only
 * the new one is a controller of the root. Sepolia still runs the v1.7.0 set.
 */
export const deployDns = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  { network, registry, root }: {
    readonly network: "mainnet" | "sepolia"
    readonly registry: ContractRef.ContractRef<typeof Abis.v1.ensRegistry>
    readonly root: ContractRef.ContractRef<typeof Abis.v1.root>
  }
) {
  const owner = { account: accounts.owner }
  const tlds = dnsTlds.map((tld) => bytesToHex(packetToBytes(tld)))

  const algorithms = {
    rsaSha1: yield* Artifact.deploy(ctx, { label: "v1.dnssec.rsaSha1", name: "v1/RSASHA1Algorithm", salt: "none" }),
    rsaSha256: yield* Artifact.deploy(ctx, {
      label: "v1.dnssec.rsaSha256",
      name: "v1/RSASHA256Algorithm",
      salt: "none"
    }),
    p256Sha256: yield* Artifact.deploy(ctx, {
      label: "v1.dnssec.p256Sha256",
      name: "v1/P256SHA256Algorithm",
      salt: "none"
    }),
    dummy: yield* Artifact.deploy(ctx, { label: "v1.dnssec.dummyAlgorithm", name: "v1/DummyAlgorithm", salt: "none" })
  }
  const digests = {
    sha1: yield* Artifact.deploy(ctx, { label: "v1.dnssec.sha1", name: "v1/SHA1Digest", salt: "none" }),
    sha256: yield* Artifact.deploy(ctx, { label: "v1.dnssec.sha256", name: "v1/SHA256Digest", salt: "none" }),
    dummy: yield* Artifact.deploy(ctx, { label: "v1.dnssec.dummyDigest", name: "v1/DummyDigest", salt: "none" })
  }

  const suffixes = yield* Artifact.deploy(ctx, {
    label: "v1.publicSuffixList",
    name: "v1/SimplePublicSuffixList",
    salt: "none"
  })
  yield* ctx.write(suffixes, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(suffixes, "addPublicSuffixes", [tlds], owner)

  // One generation of the DNS contracts: the oracle with every algorithm and digest, the offchain resolver, the
  // registrar enabled for each TLD as a controller of the root, and the oracle handed to `owner`.
  const generation = Effect.fnUntraced(function*(generation: {
    readonly suffix: "" | "V1_7"
    readonly folder: "v1" | "legacy"
    readonly previousRegistrar: ContractRef.ContractRef | undefined
  }) {
    const label = (name: string) => `v1.${name}${generation.suffix}`
    const oracle = yield* Artifact.deploy(ctx, {
      label: label("dnssecOracle"),
      name: `${generation.folder}/DNSSECImpl${generation.suffix}`,
      abi: Abis.v1.dnssecOracle,
      args: [anchors],
      salt: "none"
    })
    for (
      const [id, algorithm] of [
        [5, algorithms.rsaSha1],
        [7, algorithms.rsaSha1],
        [8, algorithms.rsaSha256],
        [
          13,
          algorithms.p256Sha256
        ],
        [253, algorithms.dummy],
        [254, algorithms.dummy]
      ] as const
    ) {
      yield* ctx.write(oracle, "setAlgorithm", [id, algorithm.address])
    }
    for (const [id, digest] of [[1, digests.sha1], [2, digests.sha256], [253, digests.dummy]] as const) {
      yield* ctx.write(oracle, "setDigest", [id, digest.address])
    }

    const offchainResolver = yield* Artifact.deploy(ctx, {
      label: label("offchainDnsResolver"),
      name: `${generation.folder}/OffchainDNSResolver${generation.suffix}`,
      abi: Abis.v1.offchainDnsResolver,
      args: [registry.address, oracle.address, "https://dnssec-oracle.ens.domains/"],
      salt: "none"
    })

    const previous = generation.previousRegistrar?.address
    const registrar = yield* Artifact.deploy(ctx, {
      label: label("dnsRegistrar"),
      name: `${generation.folder}/DNSRegistrar${generation.suffix}`,
      args: [
        generation.suffix === ""
          ? (previous === undefined ? [] : [previous])
          : "0x0000000000000000000000000000000000000000",
        offchainResolver.address,
        oracle.address,
        suffixes.address,
        registry.address
      ],
      salt: "none"
    })
    yield* ctx.write(root, "setController", [registrar.address, true], owner)
    for (const tld of tlds) yield* ctx.write(registrar, "enableNode", [tld])

    // The v1.7.0 oracle is `Owned` (`setOwner`); its successor is `Ownable`.
    yield* ctx.write(oracle, generation.suffix === "" ? "transferOwnership" : "setOwner", [accounts.owner.address])

    return { oracle, offchainResolver, registrar }
  })

  const v1_7 = yield* generation({ suffix: "V1_7", folder: "legacy", previousRegistrar: undefined })
  const current = network === "mainnet"
    ? yield* generation({ suffix: "", folder: "v1", previousRegistrar: v1_7.registrar })
    : undefined
  if (current !== undefined) yield* ctx.write(root, "setController", [v1_7.registrar.address, false], owner)

  const extendedDnsResolver = yield* Artifact.deploy(ctx, {
    label: "v1.extendedDnsResolver",
    name: "v1/ExtendedDNSResolver",
    abi: Abis.v1.extendedDnsResolver,
    salt: "none"
  })

  const live = current ?? v1_7

  return {
    dnssec: { algorithms, digests },
    publicSuffixList: suffixes,
    dnssecOracle: live.oracle,
    offchainDnsResolver: live.offchainResolver,
    dnsRegistrar: live.registrar,
    extendedDnsResolver,
    // The v1.7.0 set, which the current registrar replaced on mainnet.
    previousDns: current === undefined ? null : v1_7
  }
})
