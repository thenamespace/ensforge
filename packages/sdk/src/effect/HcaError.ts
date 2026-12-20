/**
 * Failures of hidden contract accounts (HCAs): a deployment without them, an account that fails its checks, an
 * executor or session that cannot carry a write, and executions that fail or time out. The same classes and guards
 * as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
export * from "../HcaError.ts"
