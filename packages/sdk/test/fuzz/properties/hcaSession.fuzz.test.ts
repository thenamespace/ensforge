import { HcaSession } from "@ensforge/contracts"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import { concat, type Hex, keccak256, numberToHex, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import * as Arbitraries from "../arbitraries.ts"
import { propertyRuns, seed, timeoutFor } from "../budget.ts"

const options = { timeout: timeoutFor(propertyRuns, 200), arbitrary: { seed, runs: propertyRuns } }

const replaced = <A>(items: ReadonlyArray<A>, index: number, item: A) =>
  items.map((current, at) => at === index ? item : current)

// `HCASmartSessionLib.AuthorizationStatus.Valid`.
const valid = 2

const session = Arbitrary.all({
  account: Arbitraries.address,
  sessionKey: Arbitraries.address,
  salt: Arbitraries.bytes32
})

// One to four chains, each with its own session. Chain IDs are uint64 on chain and safe integers in ensforge.
const chainSessions = Arbitrary.array(
  Arbitrary.all({ chainId: Arbitraries.int(0, Number.MAX_SAFE_INTEGER), session }),
  { minLength: 1, maxLength: 4 }
)

// `HCASessionHashes` (`test/devnet/contracts/`) exposes the validator's internal session hashing. Its ABI comes from
// its artifact, so the reads are untyped.
const harness = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const domain = toDeployment(l1).v2!.capabilities.hcaSessionDomain
  const read = (functionName: string, args: ReadonlyArray<unknown>) =>
    l1.use((client) =>
      client.readContract({
        address: l1.ensV2.hca.sessionHashes.address,
        abi: l1.ensV2.hca.sessionHashes.abi,
        functionName,
        args
      })
    )

  return { l1, domain, read }
})

DevnetTest.layer(Mainnet)("HCA session approvals against HCAOwnerAndSessionValidator", (it) => {
  // Each term spans its full on-chain width, so a narrower or reordered field fails.
  it.effect.prop(
    `HcaSession.salt binds the terms as the validator hashes them (seed ${seed})`,
    {
      sessionNonce: Arbitraries.uint(96),
      validUntil: Arbitraries.uint(48),
      resolver: Arbitraries.address,
      refundToken: Arbitraries.address,
      maxRefundExchangeRate: Arbitraries.uint(96),
      maxRefundGasOverhead: Arbitraries.uint(48),
      maxRefundAmount: Arbitraries.uint(96)
    },
    (terms) =>
      Effect.gen(function*() {
        const { read } = yield* harness

        // The session key and its index are not part of the salt.
        const onChain = yield* read("sessionAuthorizationSalt", [{
          ...terms,
          sessionKey: zeroAddress,
          sessionToEnableIndex: 0
        }])

        return onChain === HcaSession.salt(terms)
      }),
    options
  )

  it.effect.prop(
    `HcaSession.digest and HcaSession.permissionId equal HCASmartSessionLib.authorizationHashes (seed ${seed})`,
    { session },
    ({ session }) =>
      Effect.gen(function*() {
        const { read } = yield* harness

        const onChain = yield* read("authorizationHashes", [session.account, session.sessionKey, session.salt])

        return JSON.stringify(onChain)
          === JSON.stringify([HcaSession.permissionId(session), HcaSession.digest(HcaSession.signedSession(session))])
      }),
    options
  )

  it.effect.prop(
    `HcaSession.approvalDigest equals the validator's multi-chain digest, in the chains' order (seed ${seed})`,
    { sessions: chainSessions },
    ({ sessions }) =>
      Effect.gen(function*() {
        const { domain, read } = yield* harness
        const signed = sessions.map(({ chainId, session }) => ({ chainId, session: HcaSession.signedSession(session) }))

        const onChain = yield* read("multiChainDigest", [
          signed.map(({ chainId, session }) => ({
            chainId: BigInt(chainId),
            sessionDigest: HcaSession.digest(session)
          }))
        ])

        return onChain === HcaSession.approvalDigest({ domain, sessions: signed })
      }),
    options
  )

  it.effect.prop(
    `an owner's approval signed over HcaSession.typedData is valid, and a tampered one is not (seed ${seed})`,
    {
      others: Arbitrary.array(Arbitrary.all({ chainId: Arbitraries.int(0, Number.MAX_SAFE_INTEGER), session }), {
        maxLength: 3
      }),
      here: session,
      selected: Arbitraries.int(0, 3),
      owner: Arbitraries.int(0, 2),
      tampered: Arbitraries.int(0, 3)
    },
    (input) =>
      Effect.gen(function*() {
        const { domain, l1, read } = yield* harness
        const owner = [accounts.alice, accounts.bob, accounts.carol][input.owner]!
        const others = input.others.filter(({ chainId }) => chainId !== l1.chainId)
        const selected = Math.min(input.selected, others.length)
        const entries = [
          ...others.slice(0, selected),
          { chainId: l1.chainId, session: input.here },
          ...others.slice(selected)
        ]
        const signed = entries.map(({ chainId, session }) => ({ chainId, session: HcaSession.signedSession(session) }))
        const digests = signed.map(({ session }) => HcaSession.digest(session))
        const entry = (chainId: number, digest: Hex) => concat([numberToHex(chainId, { size: 8 }), digest])
        const packed = entries.map(({ chainId }, index) => entry(chainId, digests[index]!))
        const tampered = Math.min(input.tampered, packed.length - 1)
        const { chainId } = entries[tampered]!

        const signature = yield* l1.use((client) =>
          client.signTypedData({ account: owner, ...HcaSession.typedData({ domain, sessions: signed }) })
        )
        const validate = (sessions: ReadonlyArray<Hex>, index: number) =>
          read("validateMultiChainAuthorization", [
            owner.address,
            digests[selected],
            BigInt(index),
            concat([...sessions]),
            signature
          ])
        const accepted = yield* validate(packed, selected)
        const rejected = yield* Effect.all([
          validate(replaced(packed, tampered, entry(chainId + 1, digests[tampered]!)), selected),
          validate(replaced(packed, tampered, entry(chainId, keccak256(digests[tampered]!))), selected),
          // Another chain's entry, or past the last one.
          validate(packed, (selected + 1) % (packed.length + 1))
        ])

        return accepted === valid && rejected.every((status) => status !== valid)
      }),
    options
  )
})
