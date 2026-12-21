/**
 * @title Declaring an app's own records
 *
 * Declare the records an app reads and writes once, with Effect `Schema`
 * codecs, and read them with their types. A JSON text record decodes to an
 * object, and a malformed one fails instead of reaching the app.
 */
import { type Ensforge, Records } from "@ensforge/sdk"
import * as Schema from "effect/Schema"

// A text record whose stored string is JSON.
const Settings = Schema.Struct({ theme: Schema.Literals(["light", "dark"]) })

const Profile = Records.schema({
  texts: { url: Schema.String, "com.example.settings": Schema.fromJsonString(Settings) },
  addresses: { eth: true }
})

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // One request for every record the schema declares. A record that is not
  // set is `null`. A value its codec cannot decode rejects with a
  // `ResolverError` (`RecordInvalid`).
  const profile = await Records.getTyped(ens, { name, schema: Profile })

  return {
    url: profile.texts.url,
    // Typed as `{ theme: "light" | "dark" } | null`.
    theme: profile.texts["com.example.settings"]?.theme ?? "light",
    eth: profile.addresses.eth
  }
}
