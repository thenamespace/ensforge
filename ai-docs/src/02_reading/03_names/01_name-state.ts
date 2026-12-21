/**
 * @title Reading a name's state
 *
 * Read who holds a name, when it expires and where it lives, in one call. The
 * same fields describe ENSv1, ENSv2 and L2 names.
 */
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const state = await Name.get(ens, { name })

  // Unix seconds as a `bigint`, or `null` for a name that never expires.
  const toDate = (seconds: bigint | null) => seconds === null ? null : new Date(Number(seconds) * 1000)

  return {
    // `v1-unwrapped`, `v1-wrapped`, `v2-native`, `v2-migrated`, `l2`, … It
    // tells the app which screens apply, such as fuses for wrapped names.
    kind: state.kind,
    // `registered`, `grace`, `expired`, `available`, `reserved`, or
    // `external` for a name its parent's namespace manages.
    status: state.status,
    owner: state.owner,
    // Registration ends at `expiry`. The holder can still renew it until
    // `gracePeriodEnd`.
    expiry: toDate(state.expiry),
    gracePeriodEnd: toDate(state.gracePeriodEnd),
    // When the name stops resolving: the earliest expiry among the name and
    // the ancestors it depends on.
    resolvesUntil: toDate(state.resolvesUntil),
    // The resolver set on the name itself. A name served by an ancestor's
    // resolver has `inheritedResolver` instead.
    resolver: state.resolver ?? state.inheritedResolver,
    available: state.available
  }
}
