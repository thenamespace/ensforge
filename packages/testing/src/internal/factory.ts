import type { SetupModule } from "devnet/effect"

/**
 * The type of an ensforge setup module's factory.
 *
 * It repeats devnet's `SetupModule.Factory` with a call signature that returns the public
 * `SetupModule.SetupModule`, so the declarations ensforge publishes name only paths devnet exports.
 */
export interface Factory<Name extends string, Options, Data, Api, Deps extends string, E = never, R = never> {
  <const Chains extends string>(
    options: Options & { readonly chains: ReadonlyArray<Chains> }
  ): SetupModule.SetupModule<Name, Data, Api, Deps, Chains, E, R>
  readonly ref: SetupModule.Ref<Name, Data, Api>
}
