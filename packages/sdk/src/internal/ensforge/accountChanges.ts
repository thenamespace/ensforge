import type * as Ensforge from "../../Ensforge.ts"

/**
 * Where a client keeps its subscription. `@ensforge/react` declares the same key (`internal/account.ts`), as it cannot
 * import the sdk's internals.
 *
 * @internal
 */
export const AccountChanges = "~@ensforge/sdk/Ensforge/accountChanges" as const

/**
 * Adds to a client whose wallet switches accounts on its own, such as a wagmi connection, how to hear of a switch:
 * `subscribe` calls its listener after `ens.account` changed and returns how to stop. It is not enumerable, so
 * inspection and spreading never show it.
 *
 * @internal
 */
export const withAccountChanges = (
  ens: Ensforge.Ensforge,
  subscribe: (listener: () => void) => () => void
): Ensforge.Ensforge => Object.defineProperty(ens, AccountChanges, { value: subscribe })
