import { assert, describe, it } from "@effect/vitest"
import { InputError, Name } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const Label = Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-z0-9]{1,16}$/u)))
const encoded = Name.fromLabelhash(Name.labelhashUnsafe("nick"))

const reasonOf = <A>(result: Result.Result<A, InputError.InputError>) => {
  assert.isTrue(Result.isFailure(result))

  return Result.isFailure(result) ? result.failure.reason : undefined
}

describe("Name", () => {
  it("normalizes names and fails with InvalidName on what ENSIP-15 rejects", { meta: { cases: ["H07"] } }, () => {
    assert.strictEqual(Name.normalizeUnsafe("Nick.ETH"), "nick.eth")
    assert.strictEqual(Name.normalizeUnsafe(""), "")

    const reason = reasonOf(Name.normalize("a..b"))

    assert.strictEqual(reason?._tag, "InvalidName")
    assert.strictEqual(reason?._tag === "InvalidName" ? reason.input : undefined, "a..b")
    assert.isFalse(Name.isValid("a..b"))
  })

  it("throws from the unsafe twin the error the Result twin fails with", () => {
    const failure = Name.normalize("a..b")
    let thrown: unknown
    try {
      Name.normalizeUnsafe("a..b")
    } catch (error) {
      thrown = error
    }

    assert.isTrue(InputError.isInputError(thrown))
    assert.isTrue(Result.isFailure(failure))
    assert.deepStrictEqual(thrown, Result.isFailure(failure) ? failure.failure : undefined)
  })

  it(
    "keeps encoded labels through normalization, hashing and DNS encoding",
    { meta: { cases: ["H08", "H09"] } },
    () => {
      const name = `${encoded}.eth`

      assert.strictEqual(Name.normalizeUnsafe(name), name)
      assert.strictEqual(Name.namehashUnsafe(name), Name.namehashUnsafe("nick.eth"))
      assert.strictEqual(Name.labelhashUnsafe(encoded), Name.labelhashUnsafe("nick"))
      assert.strictEqual(Name.dnsDecodeUnsafe(Name.dnsEncodeUnsafe(name)), name)
    }
  )

  it("rejects composite and empty labels in labelhash", () => {
    assert.strictEqual(reasonOf(Name.labelhash("nick.eth"))?._tag, "InvalidName")
    assert.strictEqual(reasonOf(Name.labelhash(""))?._tag, "InvalidName")
  })

  it("rejects malformed DNS packets", { meta: { cases: ["H15"] } }, () => {
    // Truncated, trailing bytes after the root, and a label holding a dot.
    for (const data of ["0x046e6963", "0x00ff", "0x03612e6200", "0x"] as const) {
      assert.strictEqual(reasonOf(Name.dnsDecode(data))?._tag, "InvalidName", data)
    }
  })

  it("parses the root, TLDs and subnames", () => {
    assert.deepStrictEqual(Name.parseUnsafe(""), {
      labels: [],
      label: "",
      tld: "",
      parent: null,
      is2ld: false,
      isSubname: false
    })
    assert.deepStrictEqual(Name.parseUnsafe("Pay.Nick.eth"), {
      labels: ["pay", "nick", "eth"],
      label: "pay",
      tld: "eth",
      parent: "nick.eth",
      is2ld: false,
      isSubname: true
    })
    assert.strictEqual(reasonOf(Name.toTokenId(""))?._tag, "InvalidName")
  })

  it("checks normalized names with the Normalized schema", () => {
    const is = Schema.is(Name.Normalized)

    assert.isTrue(is("nick.eth"))
    assert.isTrue(is(`${encoded}.eth`))
    assert.isFalse(is("Nick.eth"))
    assert.isFalse(is("a..b"))
  })

  it.prop("DNS-decodes what it DNS-encodes", { labels: Schema.NonEmptyArray(Label) }, ({ labels }) => {
    const name = labels.join(".")

    return Name.dnsDecodeUnsafe(Name.dnsEncodeUnsafe(name)) === Name.normalizeUnsafe(name)
  })

  it.prop("normalizes idempotently", { labels: Schema.NonEmptyArray(Label) }, ({ labels }) => {
    const once = Name.normalizeUnsafe(labels.join("."))

    return Name.normalizeUnsafe(once) === once
  })
})
