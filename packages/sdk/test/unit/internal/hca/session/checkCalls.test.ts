import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments, Roles, VerifiableProxy } from "@ensforge/contracts"
import type { Plan } from "@ensforge/sdk"
import { Ensforge, HcaSession } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, keccak256, zeroAddress, zeroHash } from "viem"
import { mainnet } from "viem/chains"

const v2 = Deployments.mainnet.v2
const layer = Ensforge.layer({ chain: mainnet })
const hca: Address = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
const owner: Address = "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539"
const stranger: Address = "0x00000000000000000000000000000000000000cc"
const refundToken = v2.paymentTokens.usdc
const salt = VerifiableProxy.ownedResolverSalt(hca)
const resolver = VerifiableProxy.predictAddress({ factory: v2.verifiableFactories.resolvers, deployer: hca, salt })

const session = new HcaSession.Session({
  chainId: 1,
  hca,
  owner,
  sessionKey: "0x0000000000000000000000000000000000000001",
  terms: new HcaSession.Terms({
    validUntil: 1_800_000_000,
    sessionNonce: 0n,
    resolver,
    refundToken,
    maxRefundExchangeRate: 20_000_000_000n,
    maxRefundGasOverhead: 500_000n,
    maxRefundAmount: 100_000_000n
  }),
  permissionId: zeroHash,
  sessionDigest: zeroHash,
  chains: [{ chainId: 1, sessionDigest: zeroHash }],
  ownerSignature: "0x",
  signingDomain: "smart-session"
})

const call = (to: Address, data: Plan.Call["data"], value = 0n): Plan.Call => ({ to, data, value })
const commit = call(
  v2.contracts.ethRegistrar,
  encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [zeroHash] })
)
const register = (options: { readonly to?: Address; readonly subregistry?: Address; readonly resolver?: Address }) =>
  call(
    v2.contracts.ethRegistrar,
    encodeFunctionData({
      abi: Abis.v2.ethRegistrar,
      functionName: "register",
      args: [
        "session-name",
        options.to ?? owner,
        zeroHash,
        options.subregistry ?? zeroAddress,
        options.resolver ?? resolver,
        31_536_000n,
        refundToken,
        zeroHash
      ]
    })
  )
const setText = encodeFunctionData({
  abi: Abis.v2.permissionedResolver,
  functionName: "setText",
  args: ["0x00", "url", "https://ens.domains"]
})
const deploy = (grants: ReadonlyArray<{ readonly account: Address; readonly roleBitmap: bigint }>) =>
  call(
    v2.verifiableFactories.hcaOwnerAndSessionValidator,
    encodeFunctionData({
      abi: Abis.v2.verifiableFactory,
      functionName: "deployProxy",
      args: [
        v2.implementations.permissionedResolver,
        salt,
        encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "initialize", args: [grants, [setText]] })
      ]
    })
  )
const everyRole = Roles.enhancedAccessControl.allRoles
const permit = (token: Address, value: bigint) =>
  call(
    token,
    encodeFunctionData({
      abi: Abis.shared.erc2612,
      functionName: "permit",
      args: [owner, hca, value, 1n, 27, zeroHash, zeroHash]
    })
  )
const pull = (token: Address, value: bigint) =>
  call(
    token,
    encodeFunctionData({ abi: Abis.shared.erc20, functionName: "transferFrom", args: [owner, hca, value] })
  )
const approve = (spender: Address) =>
  call(refundToken, encodeFunctionData({ abi: Abis.shared.erc20, functionName: "approve", args: [spender, 1n] }))

const check = (calls: ReadonlyArray<Plan.Call>) => HcaSession.checkCalls({ session, calls }).pipe(Effect.provide(layer))

// The refused call and why, or `undefined` when the policy allows every call.
const refusal = (calls: ReadonlyArray<Plan.Call>) =>
  check(calls).pipe(
    Effect.flip,
    Effect.map((error) =>
      error._tag === "HcaError" && error.reason._tag === "HcaActionNotAllowed" ? error.reason : undefined
    ),
    Effect.orElseSucceed(() => undefined)
  )

describe("HcaSession.checkCalls", () => {
  it.effect("allows a registration to the owner with the session's resolver, its deployment and its records", () =>
    Effect.gen(function*() {
      const multicall = encodeFunctionData({
        abi: Abis.v2.permissionedResolver,
        functionName: "multicall",
        args: [[setText, setText]]
      })

      yield* check([
        commit,
        register({}),
        deploy([{ account: hca, roleBitmap: everyRole }, { account: owner, roleBitmap: everyRole }]),
        call(resolver, setText),
        call(resolver, multicall),
        approve(v2.contracts.ethRegistrar)
      ])
    }))

  it.effect("refuses what the validator's session policy refuses", () =>
    Effect.gen(function*() {
      const refused = [
        [register({ subregistry: stranger }), "the subregistry must be empty"],
        [register({ to: stranger }), "names must be registered to the HCA's owner"],
        [register({ resolver: stranger }), "the resolver must be the session's"],
        [call(v2.contracts.ethRegistrar, commit.data, 1n), "sessions send no value"],
        [
          call(
            resolver,
            encodeFunctionData({
              abi: Abis.v2.permissionedResolver,
              functionName: "multicall",
              args: [[keccak256("0x")]]
            })
          ),
          "only record setters on the session's resolver"
        ],
        [deploy([{ account: hca, roleBitmap: everyRole }]), "only the session's resolver may be deployed"],
        [approve(stranger), "payment approvals go to the registrar only"],
        [call(stranger, setText), "not part of the session policy"]
      ] as const

      for (const [refusedCall, reason] of refused) {
        const found = yield* refusal([refusedCall])

        assert.include(found?.detail, reason)
        assert.deepStrictEqual(found?.call, refusedCall)
      }
    }))

  it.effect("allows one permit pull of the refund token from the owner, next to an action (H4)", () =>
    Effect.gen(function*() {
      yield* check([permit(refundToken, 5n), pull(refundToken, 5n), commit])

      const pairs = [
        [[permit(refundToken, 5n), pull(refundToken, 5n), permit(refundToken, 5n), pull(refundToken, 5n), commit], 2],
        [[permit(refundToken, 5n), pull(refundToken, 5n)], 0],
        [[permit(refundToken, 5n), pull(refundToken, 4n), commit], 0],
        [[permit(v2.paymentTokens.dai, 5n), pull(v2.paymentTokens.dai, 5n), commit], 0],
        [[pull(refundToken, 5n), commit], 0]
      ] as const
      for (const [calls, index] of pairs) {
        const found = yield* refusal(calls)

        assert.deepStrictEqual(found?.call, calls[index])
      }
    }))
})
