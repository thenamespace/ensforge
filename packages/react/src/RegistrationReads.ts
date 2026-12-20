/**
 * The reads of registrations and renewals (the sdk's `Registration` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Registration from "@ensforge/sdk/effect/Registration"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseRegistration from "@ensforge/sdk/Registration"

import * as Read from "./Read.ts"

/**
 * Reads whether a name can be registered.
 *
 * **Details**
 *
 * The `Read` of `Registration.isAvailable` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registration.isAvailable"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const isAvailable: Read.Read<PromiseRegistration.isAvailable.Parameters, boolean, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Registration.isAvailable", run: Registration.isAvailable })

/**
 * Reads the price of registering a name.
 *
 * **Details**
 *
 * The `Read` of `Registration.getPrice` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registration.getPrice"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getPrice: Read.Read<
  PromiseRegistration.getPrice.Parameters,
  Registration.Price,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Registration.getPrice", run: Registration.getPrice })

/**
 * Reads the price of renewing a name.
 *
 * **Details**
 *
 * The `Read` of `Registration.getRenewalPrice` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registration.getRenewalPrice"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRenewalPrice: Read.Read<
  PromiseRegistration.getRenewalPrice.Parameters,
  Registration.RenewalPrice,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Registration.getRenewalPrice", run: Registration.getRenewalPrice })

/**
 * Reads the registrar's rules: durations, commitment ages and tokens.
 *
 * **Details**
 *
 * The `Read` of `Registration.getParameters` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registration.getParameters"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getParameters: Read.Read<
  PromiseRegistration.getParameters.Parameters,
  Registration.Parameters,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Registration.getParameters", run: Registration.getParameters })

/**
 * Reads whether a commitment can be revealed yet.
 *
 * **Details**
 *
 * The `Read` of `Registration.getCommitmentStatus` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registration.getCommitmentStatus"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getCommitmentStatus: Read.Read<
  PromiseRegistration.getCommitmentStatus.Parameters,
  Registration.CommitmentStatus,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Registration.getCommitmentStatus", run: Registration.getCommitmentStatus })
