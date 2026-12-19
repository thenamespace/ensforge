/**
 * Resolvers: what kind a resolver is, who may write to it, and the record profiles it supports.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Root from "../Resolver.ts"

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
