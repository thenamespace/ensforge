/**
 * Resolvers: what kind a resolver is, who may write to it, and the record profiles it supports; and the writes that
 * set, link, deploy and upgrade them.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/resolver/get.ts"
import * as copies from "../internal/resolver/recordCopy.ts"
import * as Root from "../Resolver.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * What a resolver contract is; see `Resolver.Kind` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind = Root.Kind

/**
 * Who may change records on a resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Authorization = Root.Authorization

/**
 * The record profiles a resolver supports.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Profiles = Root.Profiles

/**
 * The resolver of a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Info = Root.Info

/**
 * A name's record set on a PermissionedResolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Link = Root.Link

/**
 * Describes the resolver of a name; see `Resolver.get` in the Promise API.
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
 * Reads the record set a name uses on its PermissionedResolver; see `Resolver.getLink` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getLink: {
  (
    options: Root.getLink.Parameters & { readonly strict: true }
  ): Effect.Effect<Link, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.getLink.Parameters): Effect.Effect<Link | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getLink.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getLink(ens, options)) as never

/**
 * Sends any resolver call for a name through the Universal Resolver; see `Resolver.resolve` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const resolve = (
  options: Root.resolve.Parameters
): Effect.Effect<Root.resolve.Result, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.resolve(ens, options))

/**
 * The records a name's resolver holds that a copy carries to another resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RecordCopy = Root.RecordCopy

/**
 * Reads what `Resolver.set` with `records: "copy"` would copy from a name's resolver; see `Resolver.getRecordCopy` in
 * the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRecordCopy = (
  options: Root.getRecordCopy.Parameters
): Effect.Effect<RecordCopy, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => copies.getRecordCopy(ens, options))

/**
 * Points a name at a resolver, or removes its resolver, keeping, copying or clearing its records; see `Resolver.set` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set: typeof Root.set = Root.set

/**
 * Points a name at another name's record set on its PermissionedResolver, or unlinks it; see `Resolver.link` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const link: typeof Root.link = Root.link

/**
 * Deploys an ENSv2 PermissionedResolver, optionally with records, and points a name at it; see `Resolver.deploy` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy: typeof Root.deploy = Root.deploy

/**
 * Upgrades a name's PermissionedResolver to another implementation; see `Resolver.upgrade` in the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade: typeof Root.upgrade = Root.upgrade
