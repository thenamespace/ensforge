/**
 * ENSv2 registries: what a registry is, its parent and canonical name, and whether it can be upgraded; and the writes
 * that deploy, attach, describe, upgrade and replace them.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/registry/inspect.ts"
import * as Root from "../Registry.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * What an ENSv2 registry is; see `Registry.Kind` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind = Root.Kind

/**
 * Why a registry cannot be upgraded; see `Registry.UpgradeBlocker` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type UpgradeBlocker = Root.UpgradeBlocker

/**
 * Which implementation build a registry runs; see `Registry.Build` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Build = Root.Build

/**
 * An ENSv2 registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Info = Root.Info

/**
 * A registry, given by address or as a name's subregistry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Target = Root.Target

/**
 * Describes an ENSv2 registry; see `Registry.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get: {
  (options: Root.get.Parameters & { readonly strict: true }): Effect.Effect<Info, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.get.Parameters): Effect.Effect<Info | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.get.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.get(ens, options)) as never

/**
 * Deploys an ENSv2 UserRegistry, optionally as a name's subregistry; see `Registry.deploy` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy: typeof Root.deploy = Root.deploy

/**
 * Makes a registry the subregistry of an ENSv2 name, or detaches it; see `Registry.attach` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const attach: typeof Root.attach = Root.attach

/**
 * Sets the metadata URI of a registry's tokens; see `Registry.setUri` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setUri: typeof Root.setUri = Root.setUri

/**
 * Upgrades a registry to another implementation; see `Registry.upgrade` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade: typeof Root.upgrade = Root.upgrade

/**
 * Moves an ENSv2 name's subnames to a new UserRegistry and makes it the name's subregistry; see `Registry.replace` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const replace: typeof Root.replace = Root.replace
