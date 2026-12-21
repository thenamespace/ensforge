import { Devnet } from "devnet/effect"

import { captureChain, capturedChain, captureOf } from "./modules/captures.ts"

/**
 * The chains `scripts devnet-capture` copies mainnet and Sepolia into: one `capture` per network, at the block the
 * recordings pinned. Tests never start it; they start `Captured`.
 *
 * @internal
 */
export class CaptureSources extends Devnet.make("ens-capture-sources").add({
  mainnet: captureChain("mainnet"),
  sepolia: captureChain("sepolia")
}).enable(captureOf("mainnet"), captureOf("sepolia")) {}

/**
 * Mainnet and Sepolia as `CaptureSources` copied them: real contracts at their real addresses, with the state the
 * recorded resolutions read, from committed state files. No test reaches an RPC; the recorded gateway answers
 * replay through MSW.
 *
 * @internal
 */
export class Captured extends Devnet.make("ens-captured").add({
  mainnet: capturedChain("mainnet"),
  sepolia: capturedChain("sepolia")
}) {}
