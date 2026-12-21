import { assert, describe, it } from "@effect/vitest"
import { InputError, Name } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { concat, type Hex, keccak256, size, stringToHex, toHex } from "viem"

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
    assert.strictEqual(reasonOf(Name.beautify("a..b"))?._tag, "InvalidName")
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
      assert.strictEqual(Name.beautifyUnsafe(`${encoded}.ξ.eth`), `${encoded}.Ξ.eth`)
      assert.deepStrictEqual(Name.split(name)[0], {
        input: encoded,
        offset: 0,
        normalized: encoded,
        script: null,
        emoji: false,
        error: null
      })
    }
  )

  it("reads each label with its string offset, and rejects a label of mixed scripts as a whole", () => {
    const labels = Name.split("💩.Nick.раураl")

    assert.deepStrictEqual(labels.map((label) => [label.input, label.offset, label.normalized, label.script]), [
      ["💩", 0, "💩", "Emoji"],
      ["Nick", 3, "nick", "ASCII"],
      ["раураl", 8, null, null]
    ])
    assert.isTrue(labels[0]?.emoji)
    assert.isNotNull(labels[2]?.error)
    assert.deepStrictEqual(Name.split(""), [])
  })

  it.prop(
    "tokenizes any text into tokens whose inputs spell it",
    { text: Schema.String },
    ({ text }) => Name.tokenize(text).map((token) => token.input).join("") === text
  )

  it("escapes invisible characters and a leading combining mark, and keeps emoji whole", () => {
    assert.strictEqual(Name.escape("nick\u200b.eth"), "nick{200B}.eth")
    assert.strictEqual(Name.escape("\u0301a"), "◌\u0301a")
    assert.strictEqual(Name.escape("\u{1F468}\u200d\u{1F4BB}\u200d.eth"), "\u{1F468}\u200d\u{1F4BB}{200D}.eth")
  })

  it("flags labels that read like EVM, Bitcoin or Solana addresses", () => {
    const vitalik = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
    const cases: Array<[string, boolean]> = [
      [`${vitalik}.eth`, true],
      [`${vitalik.slice(0, 10)}${vitalik.slice(-12)}.eth`, true],
      ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045.eth", true],
      [`pay.${vitalik}.eth`, true],
      ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq.eth", true],
      ["1LfdMrcyu1TfXrVTKoEAtYMRdgkySWFNSk.eth", true],
      ["3j98t1wpez73cnmqviecrnyiwrnqrhwnly.eth", true],
      ["9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM.eth", true],
      ["bbvcvtbhgumnlmwlbymfesxdll73pdtrhhpxcyxrtyyo.eth", true],
      ["vitalik.eth", false],
      ["0xdeadbeef.eth", false],
      ["thebestcoffeeshopinnewyorkcity2024.eth", false],
      ["hello1world2hello3world4abc.eth", false],
      ["bc1isthebestnameforbitcoinfansallaroundyou.eth", false],
      ["👍👍👍.eth", false]
    ]

    assert.deepStrictEqual(cases.map(([name]): [string, boolean] => [name, Name.looksLikeAddress(name)]), cases)
  })

  it("rejects composite and empty labels in labelhash", () => {
    assert.strictEqual(reasonOf(Name.labelhash("nick.eth"))?._tag, "InvalidName")
    assert.strictEqual(reasonOf(Name.labelhash(""))?._tag, "InvalidName")
  })

  it("rejects malformed DNS packets", { meta: { cases: ["H15"] } }, () => {
    // Truncated, trailing bytes after the root, and empty.
    for (const data of ["0x046e6963", "0x00ff", "0x"] as const) {
      assert.strictEqual(reasonOf(Name.dnsDecode(data))?._tag, "InvalidName", data)
    }
  })

  it(
    "decodes labels text cannot carry as the hash of their bytes",
    { meta: { cases: ["H04", "H05", "H06"] } },
    () => {
      const packet = (label: Hex) => concat([toHex(size(label), { size: 1 }), label, "0x0365746800"])
      const hashed = (label: Hex) => `[${keccak256(label).slice(2)}].eth`

      // A dot, a stray bracket, a bracketed non-label and bytes that are not UTF-8.
      for (
        const label of [stringToHex("8436.x"), stringToHex("a]b"), stringToHex(`[${"AB".repeat(32)}]`), "0xff"] as const
      ) {
        assert.strictEqual(Name.dnsDecodeUnsafe(packet(label)), hashed(label), label)
      }
      // An encoded label stays as written: it is how the contracts carry a label known only by its hash.
      assert.strictEqual(Name.dnsDecodeUnsafe(packet(stringToHex(encoded))), `${encoded}.eth`)
    }
  )

  it("parses the root, TLDs and subnames", () => {
    assert.deepStrictEqual(Name.parseUnsafe(""), {
      labels: [],
      label: "",
      tld: "",
      parent: null,
      is2ld: false,
      isSubname: false
    })
    // ensjs answers `""` for the parent of a TLD; ensforge says it has none, like the root.
    assert.strictEqual(Name.parseUnsafe("eth").parent, null)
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
