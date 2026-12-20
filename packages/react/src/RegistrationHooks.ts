/**
 * Hooks that read registrations.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as Registration from "@ensforge/sdk/effect/Registration"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseRegistration from "@ensforge/sdk/Registration"

import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"
import * as RegistrationReads from "./RegistrationReads.ts"

/**
 * Reads whether a name can be registered.
 *
 * **Details**
 *
 * - A registration sent through `useRegister` reads it again.
 *
 * @see `Registration.isAvailable`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useAvailability = (
  options: PromiseRegistration.isAvailable.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<boolean, EnsforgeError.EnsforgeError> => useRead(RegistrationReads.isAvailable, options, config)

/**
 * Reads the price of registering a name for a duration.
 *
 * @see `Registration.getPrice`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useRegistrationPrice = (
  options: PromiseRegistration.getPrice.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<Registration.Price, EnsforgeError.EnsforgeError> => useRead(RegistrationReads.getPrice, options, config)
