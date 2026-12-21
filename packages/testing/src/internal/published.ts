import type { Chain, Devnet } from "devnet/effect"

/**
 * A declaration's type spelled with devnet's public aliases (`Devnet.Devnet`, `Chain.Declaration`).
 */
export type Published<D> = D extends Devnet.Devnet<infer Id, infer Chains, infer Modules> ? Devnet.Devnet<
    Id,
    {
      readonly [K in keyof Chains]: Chains[K] extends Chain.Declaration<infer F, infer I, infer P>
        ? Chain.Declaration<F, I, P>
        : never
    },
    Modules
  >
  : never

/**
 * Returns `declaration` typed as {@link Published}.
 *
 * The inferred type of a declaration names devnet's internal modules, which its exports map closes, so the published
 * `.d.ts` would not resolve for consumers. This is the identity at runtime.
 */
export const published = <D extends Devnet.Devnet.Any>(declaration: D): Published<D> =>
  declaration as unknown as Published<D>
