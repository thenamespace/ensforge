/**
 * @title Checking a form before writing
 *
 * Run the checks `Records.set` runs on record values while the user types, so
 * the form refuses what the write would. Nothing is read from the chain.
 */
import { type Ensforge, InputError, Records } from "@ensforge/sdk"

export const program = async (_ens: Ensforge.Ensforge, name: string) => {
  // What the user typed. The ETH address is too short.
  const form = { url: "https://example.com", eth: "0x1234", btc: "" }

  try {
    const changes = await Records.validate({
      texts: { url: form.url },
      // An empty field deletes the record: `null` deletes, and a record left
      // out stays as it is.
      addresses: { eth: form.eth, btc: form.btc === "" ? null : form.btc }
    })

    // The values passed: build the write from them.
    return { valid: true, write: Records.set({ name, ...changes }).operation }
  } catch (error) {
    // `InvalidAddress`, `InvalidCoinType`, `InvalidContentHash` or
    // `InvalidRecordValue`, with a message to show next to the field.
    if (InputError.isInputError(error)) return { valid: false, reason: error.reason._tag, message: error.message }
    throw error
  }
}
