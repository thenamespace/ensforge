/**
 * @title Batching steps and paying gas with a paymaster
 *
 * Send consecutive steps as one EIP-5792 bundle when the wallet supports
 * atomic batches, and let an ERC-7677 paymaster pay for them.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const writes = [
    Records.set({ name, texts: { description: "Builder" } }),
    Records.set({ name, texts: { url: "https://example.com" } })
  ] as const

  const result = await Write.send(ens, writes, {
    // `"auto"` (the default) bundles when the wallet reports atomic batches,
    // and sends one transaction per call otherwise. `"batch"` always bundles,
    // and fails with `WalletError` (`WalletBatchUnsupported`) without support.
    mode: "auto",
    // The most calls one bundle holds; a longer plan goes in several.
    maxBundleCalls: 10,
    // The wallet must report `paymasterService`. The URL comes from the
    // environment, as every service credential should.
    ...(process.env["PAYMASTER_URL"] === undefined ? {} : { paymaster: { url: process.env["PAYMASTER_URL"] } })
  })

  // Set when the steps went as a bundle.
  return { bundleId: result.bundleId ?? null, hashes: result.hashes }
}
