/**
 * Facts about the running ensforge package.
 *
 * @stability stable
 * @since 1.3.0
 */
import { version as packageVersion } from "./internal/version.ts"

/**
 * The version of `@ensforge/sdk` that is running.
 *
 * **Example** (Reading the version)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 *
 * typeof Ensforge.version // => "string"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const version: string = packageVersion
