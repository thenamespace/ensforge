import { assert, describe, it } from "@effect/vitest"
import { Deployments, HcaSession } from "@ensforge/contracts"
import { concat, encodeAbiParameters, type Hex, keccak256, maxUint256, stringToHex } from "viem"

// HCASmartSessionLib (contracts-v2 v2.0.2) hard-codes these instead of deriving them from the EIP-712 types.
const signedSessionTypehash = "0x984917e689987af96289e12c5f5e934fcdf1df4186108f69ff7e8c3df950ce33"
const chainSessionTypehash = "0xabc350ff4773ba356e85e2d2ee58d7d7511767acdb108b59058f5b4a5afc074b"
const multiChainSessionTypehash = "0xb4323194e4ca3723804b96dc7a0960bde1afff2b080b8b288fdc264c82e21357"
const defaultSignedPermissionsHash = "0x242b79d1322c5e6b12b617584cc2d5766cf18be6feb6acfa469ccf289e11e504"

const domainSeparators = {
  // The mainnet library's SMART_SESSION_DOMAIN_SEPARATOR.
  "smart-session": "0xe4b7e03cf1e8e7a6af0eec6f72a68d532e03fdaad0b8326461731cb31803a084",
  // The Sepolia library derives its separator from the name and version alone.
  hca: keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }],
      [
        keccak256(stringToHex("EIP712Domain(string name,string version)")),
        keccak256(stringToHex("ENS HCA Authorization")),
        keccak256(stringToHex("1"))
      ]
    )
  )
} as const

const account = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
const sessionKey = "0x1111111111111111111111111111111111111111"
const salt = HcaSession.salt({
  sessionNonce: BigInt(3),
  validUntil: BigInt(1_800_000_000),
  resolver: "0x04B48A429040bD220157E7A4b1CB46579A1F4750",
  refundToken: Deployments.mainnet.v2.paymentTokens.usdc,
  maxRefundExchangeRate: BigInt(20_000_000_000),
  maxRefundGasOverhead: BigInt(500_000),
  maxRefundAmount: BigInt(100_000_000)
})
const session = HcaSession.signedSession({ account, sessionKey, salt })

// `authorizationHashes` of the validator library, written out with viem.
const validatorInitData = encodeAbiParameters([{ type: "uint256" }, { type: "address[]" }], [BigInt(1), [sessionKey]])
const sessionDigest = keccak256(
  encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "address" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "address" },
      { type: "bytes32" },
      { type: "address" }
    ],
    [
      signedSessionTypehash,
      account,
      maxUint256,
      BigInt(0),
      defaultSignedPermissionsHash,
      salt,
      HcaSession.ownableSessionValidator,
      keccak256(validatorInitData),
      HcaSession.smartSessionEmissary
    ]
  )
)

describe("HcaSession", () => {
  it("hashes a session as the validator does", () => {
    assert.strictEqual(HcaSession.digest(session), sessionDigest)
  })

  it("derives the permission id as the validator does", () => {
    const expected = keccak256(
      encodeAbiParameters(
        [{ type: "address" }, { type: "bytes" }, { type: "bytes32" }],
        [HcaSession.ownableSessionValidator, validatorInitData, salt]
      )
    )

    assert.strictEqual(HcaSession.permissionId({ sessionKey, salt }), expected)
  })

  it.each(["smart-session", "hca"] as const)("signs a multi-chain approval under the %s domain", (domain) => {
    const chainIds = [1, 11155111]

    const chainSessionHashes = chainIds.map((chainId) =>
      keccak256(
        encodeAbiParameters(
          [{ type: "bytes32" }, { type: "uint64" }, { type: "bytes32" }],
          [chainSessionTypehash, BigInt(chainId), sessionDigest]
        )
      )
    )
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "bytes32" }],
        [multiChainSessionTypehash, keccak256(concat(chainSessionHashes))]
      )
    )
    const expected: Hex = keccak256(concat(["0x1901", domainSeparators[domain], structHash]))

    const actual = HcaSession.approvalDigest({ domain, sessions: chainIds.map((chainId) => ({ chainId, session })) })

    assert.strictEqual(actual, expected)
  })
})
