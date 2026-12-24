import * as Write from "@ensforge/sdk/Write"
import * as Arr from "effect/Array"
import * as Str from "effect/String"

import { fieldSubjects, parentsOf, type Subjects } from "./subjects.ts"

/**
 * What writes are about, from the options their `Write.key`s spell out: their names and those names' parents, whose
 * state decides whether the writes can be planned, and their accounts.
 *
 * @internal
 */
export const writeSubjects = (
  writes: ReadonlyArray<Write.Write.Any>
): Pick<Subjects, "names" | "addresses"> => {
  const options = Arr.map(
    writes,
    (write) => fieldSubjects(JSON.parse(Str.slice(write.operation.length + 1)(Write.key(write))))
  )
  const names = Arr.flatMap(options, (subjects) => subjects.names)

  return {
    names: [...names, ...parentsOf(names)],
    addresses: Arr.flatMap(options, (subjects) => subjects.addresses)
  }
}
