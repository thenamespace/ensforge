/**
 * Write plans: the transactions a write sends, step by step, as plain data. The same types and pure helpers as the
 * Promise API, with the failures of reads in the error channel.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Result from "effect/Result"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as previewing from "../internal/preview/preview.ts"
import * as Plan_ from "../Plan.ts"
import type * as PlanError from "../PlanError.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * The transactions a write sends, grouped into steps; see `Plan.Plan` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Plan = Plan_.Plan

/**
 * One contract call.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Call = Plan_.Call

/**
 * Calls sent together.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Step = Plan_.Step

/**
 * What the sender needs before the plan can succeed.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Requirement = Plan_.Requirement

/**
 * Something the sender should know before sending.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Warning = Plan_.Warning

/**
 * A cost of sending the plan, beyond the calls' own values.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Fee = Plan_.Fee

/**
 * A contract the plan deploys.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Deployment = Plan_.Deployment

/**
 * How far a sent plan got.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Progress = Plan_.Progress

/**
 * The outcome of simulating a plan.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Simulation = Plan_.Simulation

/**
 * The gas and value sending a plan takes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Estimate = Plan_.Estimate

/**
 * Where sent plans keep their progress.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Storage = Plan_.Storage

/**
 * What a plan changes, so caches of those names and addresses can be dropped once it is sent.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Touches = Plan_.Touches

/**
 * A read a step checks right before it is sent; see `Plan.Precondition` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Precondition = Plan_.Precondition

/**
 * A record write an ERC-7884 resolver hands to its gateway; see `Plan.OffchainWrite` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type OffchainWrite = Plan_.OffchainWrite

/**
 * The code of a plan warning; see `Plan.WarningCode` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type WarningCode = Plan_.WarningCode

/**
 * What sending a plan would change; see `Plan.Preview` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Preview = Plan_.Preview

/**
 * One value a plan changes; see `Plan.Change` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Change = Plan_.Change

/**
 * A change of one field of a name; see `Plan.NameChange` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameChange<F extends string, A> = Plan_.NameChange<F, A>

/**
 * A record write a plan hands to a resolver's gateway, which a preview cannot simulate.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type OffchainChange = Plan_.OffchainChange

/**
 * Checks whether a value has the shape of a plan.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isPlan: (u: unknown) => u is Plan_.Plan = Plan_.isPlan

/**
 * Writes a plan or its progress as JSON, bigints as decimal strings.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const toJson: (value: Plan_.Plan | Plan_.Progress) => string = Plan_.toJson

/**
 * Keeps progress in memory, for one process: the default storage.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const memoryStorage: () => Plan_.Storage = Plan_.memoryStorage

/**
 * Keeps progress in the browser's `localStorage`, under one key.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const localStorage: (key?: string) => Plan_.Storage = Plan_.localStorage

/**
 * Merges plans into one that sends them in order; see `Plan.merge` in the Promise API.
 *
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const merge: (
  plans: readonly [Plan_.Plan, ...ReadonlyArray<Plan_.Plan>]
) => Result.Result<Plan_.Plan, PlanError.PlanError> = Plan_.merge

/**
 * Merges plans into one that sends them in order, throwing when they cannot be merged.
 *
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const mergeUnsafe: (plans: readonly [Plan_.Plan, ...ReadonlyArray<Plan_.Plan>]) => Plan_.Plan = Plan_.mergeUnsafe

/**
 * Reads a plan `Plan.toJson` wrote, failing with `PlanError` (`PlanInvalid`) when the text is not a plan.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJson: (text: string) => Result.Result<Plan_.Plan, PlanError.PlanError> = Plan_.fromJson

/**
 * Reads a plan `Plan.toJson` wrote, throwing when the text is not one.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJsonUnsafe: (text: string) => Plan_.Plan = Plan_.fromJsonUnsafe

/**
 * Reads progress `Plan.toJson` wrote, failing with `PlanError` (`PlanInvalid`) when the text is not a plan's
 * progress.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const progressFromJson: (text: string) => Result.Result<Plan_.Progress, PlanError.PlanError> =
  Plan_.progressFromJson

/**
 * Reads progress `Plan.toJson` wrote, throwing when the text is not a plan's progress.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const progressFromJsonUnsafe: (text: string) => Plan_.Progress = Plan_.progressFromJsonUnsafe

/**
 * Shows what sending a plan would change, before anyone signs it; see `Plan.preview` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const preview = (
  options: Plan_.preview.Parameters
): Effect.Effect<Plan_.Preview, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => previewing.preview(ens, options))
