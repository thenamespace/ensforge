/**
 * @title Saving an app's own records
 *
 * Write records a `Records.schema` declares from their types. The schema
 * encodes them, so the app never builds the stored strings itself.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"
import * as Schema from "effect/Schema"

const Profile = Records.schema({
  texts: {
    "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.Literals(["light", "dark"]) }))
  }
})

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // A `Records.set` write. A value the codec cannot encode fails with an
  // `InputError` (`InvalidRecordValue`) when the write is sent, before the
  // wallet prompt.
  const write = Records.setTyped({
    name,
    schema: Profile,
    records: { texts: { "com.example.settings": { theme: "dark" } } }
  })

  const { hash } = await Write.send(ens, write)

  return hash
}
