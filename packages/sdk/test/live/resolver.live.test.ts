import { assert, layer } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Indexer, Records, Resolver, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { decodeFunctionResult, encodeFunctionData, namehash } from "viem"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("resolver")
const name = `${label("resolver", "main")}.eth`
const linked = `${label("resolver", "linked")}.eth`
const url = "https://resolver.ensforge.example"
// A Linea Sepolia name: Sepolia resolves it through the wildcard (ENSIP-10) resolver of `linea-sepolia.eth` and
// CCIP-Read. Basenames' Sepolia gateway failed every request when this was written (2026-12-21).
const wildcard = "test.linea-sepolia.eth"

const textCall = (node: string) =>
  encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [namehash(node), "url"] })

layer(liveClient("resolver"), { excludeTestServices: true })("Resolver on Sepolia", (it) => {
  it.effect("reads the PermissionedResolver a registration gives a name, and resolves through it", () =>
    Effect.gen(function*() {
      const { receipts } = yield* register("resolver", { names: [name, linked], records: { texts: { url } } })
      yield* Indexer.waitForBlock({ blockNumber: receipts.at(-1)!.blockNumber })

      const info = yield* Resolver.get({ name, strict: true })
      const resolved = yield* Resolver.resolve({ name, data: textCall(name) })

      assert.deepInclude(info, {
        kind: "permissioned-resolver",
        authorization: "roles",
        inherited: false,
        serving: true
      })
      assert.deepInclude(info.profiles, { text: true, addresses: true, pubkey: false })
      assert.strictEqual(resolved.resolver, info.address)
      assert.strictEqual(
        decodeFunctionResult({ abi: Abis.shared.textResolver, functionName: "text", data: resolved.data }),
        url
      )
    }))

  it.effect("resolves a name through its parent's wildcard resolver with CCIP-Read", () =>
    Effect.gen(function*() {
      const data = encodeFunctionData({
        abi: Abis.shared.addrResolver,
        functionName: "addr",
        args: [namehash(wildcard)]
      })

      const info = yield* Resolver.get({ name: wildcard })
      const resolved = yield* Resolver.resolve({ name: wildcard, data })
      const address = yield* Records.getAddress({ name: wildcard })

      assert.deepInclude(info, { kind: "extended", inherited: true })
      assert.isTrue(info?.profiles.extended)
      assert.isNotNull(address)
      assert.strictEqual(
        decodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", data: resolved.data }),
        address
      )
    }))

  it.effect("links a second name to the first name's record set", () =>
    Effect.gen(function*() {
      yield* Write.send(Resolver.link({ name: linked, to: name }))

      const [main, shared] = yield* Effect.all([
        Resolver.getLink({ name, strict: true }),
        Resolver.getLink({ name: linked, strict: true })
      ])
      const text = yield* Records.getText({ name: linked, key: "url" })

      assert.strictEqual(shared.resolver, main.resolver)
      assert.strictEqual(shared.recordId, main.recordId)
      assert.strictEqual(text, url)
    }))

  it.effect("deploys a resolver, then moves the name to it with its records copied", () =>
    Effect.gen(function*() {
      const copy = yield* Resolver.getRecordCopy({ name })
      const { value } = yield* Write.send(Resolver.deploy())

      yield* Write.send(Resolver.set({ name, resolver: value.resolver, records: "copy" }))
      const info = yield* Resolver.get({ name, strict: true })
      const text = yield* Records.getText({ name, key: "url" })

      assert.strictEqual(copy.records.texts?.url, url)
      assert.deepStrictEqual(copy.notCopied, [])
      assert.isTrue(copy.complete)
      assert.deepInclude(info, { address: value.resolver, kind: "permissioned-resolver" })
      assert.strictEqual(text, url)
    }))

  it.effect("refuses a resolver without code, and an upgrade to the implementation the resolver runs", () =>
    Effect.gen(function*() {
      const noCode = yield* Effect.flip(Write.prepare(Resolver.set({ name, resolver: signer.address })))
      const upgrade = yield* Effect.flip(Write.prepare(Resolver.upgrade({ name })))

      assert.deepStrictEqual([noCode._tag, noCode.reason._tag], ["ResolverError", "ResolverNotDeployed"])
      assert.deepStrictEqual([upgrade._tag, upgrade.reason._tag], ["InputError", "InvalidArgument"])
    }))
})
