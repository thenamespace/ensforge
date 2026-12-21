import { ens_split, ens_tokenize, safe_str_from_cps } from "@adraffy/ens-normalize"
import * as Arr from "effect/Array"

import type * as Name from "../../Name.ts"
import { encodedLabel } from "./normalize.ts"

const text = (codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints)

/**
 * ENSIP-15's report on each label of a name. Encoded labels are valid, with no script.
 *
 * @internal
 */
export const split = (name: string): ReadonlyArray<Name.Label> => {
  let offset = 0

  return Arr.map(ens_split(name), (label): Name.Label => {
    const input = text(label.input)
    const start = offset
    offset += input.length + 1
    if (encodedLabel.test(input)) {
      return { input, offset: start, normalized: input, script: null, emoji: false, error: null }
    }

    // A label whose characters normalize can still fail as a whole, such as a mix of scripts: it then has an output
    // and an error.
    const valid = label.error === undefined && label.output !== undefined

    return {
      input,
      offset: start,
      normalized: valid ? text(label.output ?? []) : null,
      script: valid ? label.type ?? null : null,
      emoji: label.emoji === true,
      error: label.error?.message ?? null
    }
  })
}

/**
 * ENSIP-15's tokens of a name, as text.
 *
 * @internal
 */
export const tokenize = (name: string): ReadonlyArray<Name.Token> =>
  Arr.map(ens_tokenize(name), (token): Name.Token => {
    switch (token.type) {
      case "valid":
        return { kind: "valid", input: text(token.cps), output: text(token.cps) }
      case "mapped":
        return { kind: "mapped", input: text([token.cp]), output: text(token.cps) }
      case "ignored":
        return { kind: "ignored", input: text([token.cp]), output: "" }
      case "disallowed":
        return { kind: "disallowed", input: text([token.cp]), output: null }
      case "emoji":
      case "nfc":
        return { kind: token.type, input: text(token.input), output: text(token.cps) }
      case "stop":
        return { kind: "stop", input: ".", output: "." }
    }
  })

/**
 * Text with the code points a display should not show raw written as `{HEX}`, emoji kept whole.
 *
 * @internal
 */
export const escape = (input: string): string => {
  const parts: Array<string> = []
  let run: Array<number> = []
  for (const token of tokenize(input)) {
    if (token.kind !== "emoji") {
      for (const char of token.input) run.push(char.codePointAt(0) ?? 0)
      continue
    }

    if (run.length > 0) parts.push(safe_str_from_cps(run))
    run = []
    parts.push(token.input)
  }
  if (run.length > 0) parts.push(safe_str_from_cps(run))

  return Arr.join(parts, "")
}
