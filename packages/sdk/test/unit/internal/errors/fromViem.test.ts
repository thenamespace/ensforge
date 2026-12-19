import { assert, describe, it } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { WalletError } from "@ensforge/sdk"
import { fromViem } from "@ensforge/sdk/internal/errors/fromViem"
import {
  type Abi,
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  encodeErrorResult,
  HttpRequestError,
  InsufficientFundsError,
  TimeoutError,
  UserRejectedRequestError
} from "viem"

const resolver = "0x00000000000000000000000000000000000000aa"
const url = "https://rpc.example/v2/sk_0123456789abcdef"

describe("fromViem", () => {
  it("decodes the revert of a contract call and names the contract and function", () => {
    const abi: Abi = Abis.shared.errors
    const data = encodeErrorResult({ abi, errorName: "NameNotAvailable", args: ["nick"] })
    const error = new ContractFunctionExecutionError(
      new ContractFunctionRevertedError({ abi, data, functionName: "register" }),
      { abi, functionName: "register", contractAddress: resolver }
    )

    const translated = fromViem(error, { operation: "Name.register" })

    assert.strictEqual(translated.reason._tag, "NameNotAvailable")
    assert.deepInclude(translated, { operation: "Name.register", contract: resolver, functionName: "register" })
  })

  it("reads a call that returned no data as a missing contract", () => {
    const error = fromViem(new ContractFunctionZeroDataError({ functionName: "resolver" }), { contract: resolver })

    assert.deepInclude(error.reason, { _tag: "ContractNotDeployed", address: resolver })
  })

  it("tells the user's refusal and an empty balance apart from RPC failures", () => {
    const rejected = fromViem(new UserRejectedRequestError(new Error("denied")), {})
    const broke = fromViem(new InsufficientFundsError({}), {})

    assert.strictEqual(rejected._tag, "WalletError")
    assert.strictEqual(rejected.reason._tag, "UserRejected")
    assert.strictEqual(broke.reason._tag, "InsufficientEth")
  })

  it("reads HTTP 429 as rate limiting, with the URL's secret redacted", () => {
    const error = fromViem(new HttpRequestError({ url, status: 429 }), {})

    assert.strictEqual(error.reason._tag, "RateLimited")
    assert.isTrue(error.isRetryable)
    assert.notInclude(error.message, "sk_0123456789abcdef")
  })

  it("reads a timeout as retryable and any other failure as a failed RPC request", () => {
    const timeout = fromViem(new TimeoutError({ body: {}, url }), {})
    const other = fromViem(new HttpRequestError({ url, status: 502 }), {})

    assert.strictEqual(timeout.reason._tag, "RpcTimeout")
    assert.deepInclude(other.reason, { _tag: "RpcRequestFailed", status: 502, url: "https://rpc.example/v2/***" })
    assert.notInclude(other.message, "sk_0123456789abcdef")
  })

  it("passes an ensforge error through unchanged", () => {
    const error = new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}) })

    assert.strictEqual(fromViem(error, { operation: "Write.send" }), error)
  })
})
