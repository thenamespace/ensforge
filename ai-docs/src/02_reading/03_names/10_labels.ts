/**
 * @title Recovering a label from its hash
 *
 * Events and contracts often know a label only by its labelhash, shown as
 * `[<hash>]`. ENSv2 registries record each label they register, so
 * `Name.getLabel` can turn the hash back into text.
 */
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Stand-in for a hash from an event: the labelhash of the name's first
  // label, and the name as it reads without the label.
  const { label, parent } = Name.parseUnsafe(name)
  const labelhash = Name.labelhashUnsafe(label)
  const encoded = Name.fromLabelhash(labelhash)

  // The label, or `null` when the LabelStore never saw it.
  const recovered = await Name.getLabel(ens, { labelhash })

  return {
    // `[<64 hex>].<parent>`: an encoded label normalizes and hashes like any
    // other, so the name still works where the label is unknown.
    encoded: parent === null ? encoded : `${encoded}.${parent}`,
    recovered
  }
}
