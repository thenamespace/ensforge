import * as Schema from "effect/Schema"

/**
 * The gateways the devnet serves, one route each: the L2 families' (one per family, and one per Namespace resolution
 * type), L2 primary names, DNSSEC proofs, and the ERC-7884 database.
 *
 * @internal
 */
export const Route = Schema.Literals([
  "basenames",
  "linea",
  "celonames",
  "durin",
  "namespace.base",
  "namespace.optimism",
  "namespace.offchain",
  "l2PrimaryNames",
  "dns",
  "offchainDatabase"
])

/**
 * @internal
 */
export type Route = typeof Route.Type

/**
 * How a test makes a route misbehave until the next revert: never answer, answer HTTP 500, answer HTTP 404 as a
 * gateway does for a name it does not know, or answer with the result's last byte flipped, which breaks a signed
 * answer's signature.
 *
 * @internal
 */
export const Override = Schema.Literals(["hang", "fail", "notFound", "tamper"])

/**
 * @internal
 */
export type Override = typeof Override.Type

/**
 * The URL resolvers name for `route` on the gateways at `base`. Without `{data}`, clients POST each lookup. The
 * ERC-7884 database takes reads as `GET /{sender}/{data}.json` and writes as a POST to the URL without that suffix,
 * as Blockful's gateway does.
 *
 * @internal
 */
export const routeUrl = (base: string, route: Route): string =>
  route === "offchainDatabase" ? `${base}${route}/{sender}/{data}.json` : `${base}${route}`
