import { Abis, Roles } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import { bytesToHex, encodeFunctionData, namehash, stringToHex, zeroAddress } from "viem"
import { packetToBytes } from "viem/ens"

import { accounts } from "../accounts.ts"
import { type Records, resolveText, setV1Records, setV2Records } from "./builders/records.ts"
import { registerV1 } from "./builders/v1.ts"
import { ownedResolver, registerV2 } from "./builders/v2.ts"
import type * as Context from "./Context.ts"
import { durations } from "./durations.ts"
import { factAddress, type Fixture } from "./Fixture.ts"
import { abis, addresses, coins, contenthashes, hugeText, texts } from "./values.ts"

/**
 * A v1 name on the current PublicResolver with `records`, written by its owner. `check` calls `records` again to know
 * what to expect, so it only reads. `prepare` sets up what the records point at, such as a minted token, once, before
 * they are written.
 */
const v1WithRecords = (
  id: string,
  label: string,
  cases: ReadonlyArray<string>,
  tags: { readonly [axis: string]: string },
  records: (c: Context.Context) => Records,
  options: {
    readonly owner?: "alice" | "bob" | undefined
    readonly prepare?: ((c: Context.Context) => Effect.Effect<void, Context.Error>) | undefined
  } = {}
): Fixture => ({
  id,
  cases,
  tags: { kind: "v1-unwrapped", resolver: "public-resolver", ...tags },
  prelaunch: Effect.fnUntraced(function*(c) {
    const owner = accounts[options.owner ?? "alice"]

    if (options.prepare !== undefined) yield* options.prepare(c)
    const name = yield* registerV1(c, { label, owner, duration: durations.active })
    yield* setV1Records(c, { resolver: name.resolver, node: name.node, from: owner, records: records(c) })

    return { name: name.name, resolver: name.resolver, owner: owner.address }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const expected = records(c)
    const resolver = { address: factAddress(facts, "resolver"), abi: Abis.v1.publicResolver }
    const node = namehash(String(facts["name"]))

    for (const [key, value] of Object.entries(expected.texts ?? {})) {
      const actual = yield* c.read(resolver, "text", [node, key])
      yield* c.expect(`text ${key.slice(0, 40)}`, actual, value)
    }
    if (expected.contenthash !== undefined) {
      const actual = yield* c.read(resolver, "contenthash", [node])
      yield* c.expect("contenthash", actual, expected.contenthash)
    }
  })
})

// An avatar pointing at token `id` of the avatar token mock: it is owned when the name's ETH address holds the token.
const tokenAvatar = (c: Context.Context, standard: "erc721" | "erc1155", id: bigint) =>
  `eip155:31337/${standard}:${c.mocks.avatarToken.address.toLowerCase()}/${id}`

const mintAvatarToken = (id: bigint) => (c: Context.Context) =>
  c.call(c.mocks.avatarToken, "mint", [accounts.alice.address, id])

const avatar = (
  kind: string,
  cases: ReadonlyArray<string>,
  uri: (c: Context.Context) => string,
  prepare?: (c: Context.Context) => Effect.Effect<void, Context.Error>
) =>
  v1WithRecords(
    `records.avatar.${kind}`,
    `avatar-${kind}`,
    cases,
    { records: "avatar", avatar: kind },
    (c) => ({ texts: { avatar: uri(c) }, addresses: [[coins.eth, accounts.alice.address]] }),
    { prepare }
  )

/**
 * Records of every encoding, avatar kinds, content hash codecs, and PermissionedResolver records.
 *
 * @internal
 */
export const records: ReadonlyArray<Fixture> = [
  v1WithRecords(
    "records.v1",
    "records-v1",
    ["M:B1", "K01", "K02", "K03", "K05", "K09", "K15", "K16", "K25", "K29", "K30", "K41"],
    { records: "full" },
    () => ({
      texts,
      addresses: [
        [coins.eth, accounts.alice.address],
        [coins.btc, addresses.btcSegwitV0.bytes],
        [coins.defaultEvm, accounts.bob.address],
        [coins.base, accounts.carol.address],
        // An explicit zero address: set, so the default EVM address must not apply.
        [coins.polygon, zeroAddress]
      ],
      contenthash: contenthashes.ipfs,
      abis,
      interfaces: [["0x01ffc9a7", accounts.carol.address]]
    })
  ),
  v1WithRecords(
    "records.btc-taproot",
    "records-taproot",
    ["K09"],
    { records: "btc-taproot" },
    () => ({ addresses: [[coins.btc, addresses.btcTaproot.bytes]] })
  ),
  // ABI records whose payloads do not decode: zlib (2) that is not a deflate stream, and truncated CBOR (4).
  v1WithRecords(
    "records.abi-malformed",
    "records-bad-abi",
    ["K27"],
    { records: "malformed-abi" },
    () => ({ texts: { url: texts.url }, abis: [[2n, "0x00ff"], [4n, "0xa1"]] })
  ),
  ...Object.entries(contenthashes).map(([codec, contenthash]) =>
    v1WithRecords(
      `records.contenthash.${codec}`,
      `contenthash-${codec}`,
      codec === "unknown" ? ["K23"] : codec === "ipfs" ? ["K21"] : ["K22"],
      { records: "contenthash", codec },
      () => ({ contenthash })
    )
  ),
  v1WithRecords(
    "records.huge-text",
    "records-huge",
    ["K19"],
    { records: "huge-text" },
    () => ({ texts: { description: hugeText } })
  ),
  avatar("https", ["K33"], () => "https://ensforge.com/avatar.png"),
  avatar("erc721-owned", ["K34"], (c) => tokenAvatar(c, "erc721", 1n), mintAvatarToken(1n)),
  avatar("erc1155", ["K35"], (c) => tokenAvatar(c, "erc1155", 2n), mintAvatarToken(2n)),
  avatar(
    "data-svg",
    ["K36"],
    () =>
      `data:image/svg+xml;base64,${
        Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>").toString("base64")
      }`
  ),
  avatar("unknown-scheme", ["K38"], () => "ftp://ensforge.com/avatar.png"),
  // The token is alice's, but this name's address is bob's: the avatar is not owned.
  v1WithRecords(
    "records.avatar.erc721-not-owned",
    "avatar-not-owned",
    ["K34"],
    { records: "avatar", avatar: "erc721-not-owned" },
    (c) => ({ texts: { avatar: tokenAvatar(c, "erc721", 3n) }, addresses: [[coins.eth, accounts.bob.address]] }),
    { owner: "bob", prepare: mintAvatarToken(3n) }
  ),
  {
    id: "records.v2",
    sepolia: true,
    cases: ["M:B5", "K02", "K04", "K31", "K24", "K26"],
    tags: { kind: "v2-native", resolver: "permissioned", records: "full" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const resolver = yield* ownedResolver(c, { admin: accounts.bob })
      const name = yield* registerV2(c, {
        label: "records-v2",
        owner: accounts.bob,
        duration: durations.active,
        resolver
      })

      yield* setV2Records(c, {
        resolver,
        name: name.name,
        from: accounts.bob,
        records: {
          texts,
          addresses: [
            [coins.eth, accounts.bob.address],
            [coins.defaultEvm, accounts.carol.address],
            // On a PermissionedResolver a zero address counts as set (`hasAddr`).
            [coins.polygon, zeroAddress]
          ],
          contenthash: contenthashes.ipfs,
          abis: [...abis, [1n << 255n, "0x5b5d"]],
          data: { "eth.ens.example": stringToHex("data record") }
        }
      })

      return { name: name.name, resolver, owner: accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* resolveText(c, {
        resolver: factAddress(facts, "resolver"),
        name: String(facts["name"]),
        key: "url"
      })

      yield* c.expect("url", url, texts.url)
    })
  },
  {
    id: "records.v2.default",
    cases: ["R21", "K40"],
    tags: { kind: "v2-native", resolver: "permissioned", records: "default-fallback" },
    v2: true,
    // Records on the DNS root `""` of a PermissionedResolver answer for names without their own.
    postlaunch: Effect.fnUntraced(function*(c) {
      const resolver = yield* ownedResolver(c, { admin: accounts.carol })
      const name = yield* registerV2(c, {
        label: "records-defaulted",
        owner: accounts.carol,
        duration: durations.active,
        resolver
      })

      yield* setV2Records(c, {
        resolver,
        name: "",
        from: accounts.carol,
        records: { texts: { url: "https://default.example" } }
      })

      return { name: name.name, resolver, defaultUrl: "https://default.example" }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* resolveText(c, {
        resolver: factAddress(facts, "resolver"),
        name: String(facts["name"]),
        key: "url"
      })

      yield* c.expect("default url", url, facts["defaultUrl"])
    })
  },
  {
    id: "records.v2.linked",
    cases: ["M:B7", "R22", "R23"],
    tags: { kind: "v2-native", resolver: "permissioned", records: "linked" },
    v2: true,
    // `records-linked.eth` shares `records-v2.eth`'s records, both on bob's resolver.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const resolver = yield* c.read(v2.ethRegistry, "getResolver", ["records-v2"])

      const name = yield* registerV2(c, {
        label: "records-linked",
        owner: accounts.bob,
        duration: durations.active,
        resolver
      })
      yield* c.call(
        { address: resolver, abi: Abis.v2.permissionedResolver },
        "linkToNode",
        [bytesToHex(packetToBytes(name.name)), namehash("records-v2.eth")],
        { account: accounts.bob }
      )

      return { name: name.name, resolver, target: "records-v2.eth" }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* resolveText(c, {
        resolver: factAddress(facts, "resolver"),
        name: String(facts["name"]),
        key: "url"
      })

      yield* c.expect("linked url", url, texts.url)
    })
  },
  {
    id: "records.v2.partial-roles",
    cases: ["M:B6", "M:D7"],
    tags: { kind: "v2-native", resolver: "permissioned", roles: "text-url-only" },
    v2: true,
    // Carol may set `url` on bob's resolver and nothing else.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const resolver = yield* c.read(v2.ethRegistry, "getResolver", ["records-v2"])
      // Record roles are granted by an example setter call: the resolver derives the resource, here the `url` key,
      // from its argument.
      const setter = encodeFunctionData({
        abi: Abis.v2.permissionedResolver,
        functionName: "setText",
        args: [bytesToHex(packetToBytes("records-v2.eth")), "url", ""]
      })

      yield* c.call(
        { address: resolver, abi: Abis.v2.permissionedResolver },
        "grantSetterRoles",
        [setter, accounts.carol.address],
        { account: accounts.bob }
      )

      return { name: "records-v2.eth", resolver, delegate: accounts.carol.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const allowed = yield* c.read(
        { address: factAddress(facts, "resolver"), abi: Abis.v2.permissionedResolver },
        "hasRoles",
        [Roles.resolverResource({ text: "url" }), Roles.resolver.setText, accounts.carol.address]
      )

      yield* c.expect("carol may set url", allowed, true)
    })
  }
]
