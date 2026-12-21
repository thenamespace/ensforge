/**
 * @title Reading a wrapped name's fuses
 *
 * Read who holds a wrapped name in the NameWrapper, which fuses are burned,
 * and when the wrapper expires it. Check fuses by name before offering an
 * action they forbid.
 */
import { type Ensforge, Wrapper } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` when no NameWrapper holds the name, such as an unwrapped or an
  // ENSv2 name.
  const data = await Wrapper.getFuses(ens, { name })
  if (data === null) return { wrapped: false }

  return {
    wrapped: true,
    // `null` once the name expired after its parent gave up control.
    holder: data.owner,
    // The burned fuses by name, such as `"cannotUnwrap"`. The NameWrapper reads
    // every fuse as unburned once the name expires.
    burned: data.burned,
    // `parentCannotControl` means the parent can no longer replace the name
    // or burn its fuses: the name is emancipated.
    emancipated: Wrapper.hasFuse(data.fuses, "parentCannotControl"),
    // Locked: it can no longer leave the NameWrapper until it expires.
    locked: Wrapper.hasFuse(data.fuses, "cannotUnwrap"),
    canTransfer: !Wrapper.hasFuse(data.fuses, "cannotTransfer"),
    // Seconds since the epoch. For a `.eth` second-level name, its registrar
    // expiry plus the 90-day grace period.
    expiry: data.expiry
  }
}
