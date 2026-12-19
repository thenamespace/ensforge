import { assert, describe, it } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"

import { namespaceDrift } from "../../networkWatch/namespace.ts"

const { mainnet, testnet } = Deployments.namespaces.namespace

// A build of @thenamespace/addresses listing exactly the profile: its chain constants and every address.
const published = [
  "const mainnetId = 1;",
  "const sepoliaId = 11155111;",
  "const baseId = 8453;",
  "const baseSepoliaId = 84532;",
  "const opId = 10;",
  ...Object.values(mainnet.hybridResolvers),
  ...Object.values(testnet.hybridResolvers),
  ...Object.values({ ...mainnet.chains, ...testnet.chains }).flatMap((contracts) => Object.values(contracts))
].join("\n")

describe("namespaceDrift", () => {
  it("is empty when the package lists the profile, whatever the case of its addresses", () => {
    const lowercase = published.replace(/0x[0-9a-fA-F]{40}/g, (address) => address.toLowerCase())

    assert.deepStrictEqual(namespaceDrift(lowercase), [])
  })

  it("reports a profile address the package dropped and a chain it added", () => {
    const source = `${published.replace(mainnet.hybridResolvers.current, "")}\nconst scrollId = 534352;`

    assert.deepStrictEqual(namespaceDrift(source), [
      `mainnet hybridResolvers.current ${mainnet.hybridResolvers.current} is no longer listed`,
      "chain 534352 is listed; Namespace names may now live there"
    ])
  })
})
