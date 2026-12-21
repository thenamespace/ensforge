/**
 * @title Describing a name's resolver
 *
 * Find which resolver serves a name, what kind it is, who may write to it and
 * which records it supports, before you show an edit form.
 */
import { type Ensforge, Resolver } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` when nothing serves the name.
  const resolver = await Resolver.get(ens, { name })
  if (resolver === null) return { _tag: "NoResolver" } as const

  return {
    _tag: "Resolver",
    address: resolver.address,
    // `public-resolver`, `permissioned-resolver`, `extended` (a wildcard or
    // CCIP-Read resolver), `dns`, …
    kind: resolver.kind,
    // `owner`: the name's owner and its approved accounts write records.
    // `roles`: accounts holding resolver roles do. `none`: nobody can.
    authorization: resolver.authorization,
    // A resolver inherited from an ancestor serves the name, but records
    // cannot be written for the name there.
    inherited: resolver.inherited,
    // The record profiles the resolver declares (ERC-165).
    supportsTexts: resolver.profiles.text,
    supportsMultichainAddresses: resolver.profiles.addresses
  } as const
}
