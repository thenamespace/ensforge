/**
 * The reads of hidden contract accounts (HCAs) (the sdk's `Hca` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Hca from "@ensforge/sdk/effect/Hca"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseHca from "@ensforge/sdk/Hca"
import type { Address } from "viem"

import * as Read from "./Read.ts"

/**
 * Reads an account's HCA.
 *
 * **Details**
 *
 * The `Read` of `Hca.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Hca.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseHca.get.Parameters, Hca.Account, EnsforgeError.EnsforgeError> = Read.make({
  key: "Hca.get",
  run: Hca.get
})

/**
 * Reads an account's HCA, failing when it cannot be used.
 *
 * **Details**
 *
 * The `Read` of `Hca.verify` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Hca.verify"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const verify: Read.Read<PromiseHca.get.Parameters, Hca.Account, EnsforgeError.EnsforgeError> = Read.make({
  key: "Hca.verify",
  run: Hca.verify
})

/**
 * Reads the address an account's HCA deploys to.
 *
 * **Details**
 *
 * The `Read` of `Hca.predictAddress` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Hca.predictAddress"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const predictAddress: Read.Read<PromiseHca.predictAddress.Parameters, Address, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Hca.predictAddress", run: Hca.predictAddress })

/**
 * Reads the gas deposit of an account's HCA.
 *
 * **Details**
 *
 * The `Read` of `Hca.getDeposit` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Hca.getDeposit"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getDeposit: Read.Read<PromiseHca.get.Parameters, bigint, EnsforgeError.EnsforgeError> = Read.make({
  key: "Hca.getDeposit",
  run: Hca.getDeposit
})

/**
 * Reads whether an HCA may upgrade to an implementation.
 *
 * **Details**
 *
 * The `Read` of `Hca.getUpgrade` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Hca.getUpgrade"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getUpgrade: Read.Read<
  PromiseHca.getUpgrade.Parameters,
  PromiseHca.getUpgrade.Value,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Hca.getUpgrade", run: Hca.getUpgrade })
