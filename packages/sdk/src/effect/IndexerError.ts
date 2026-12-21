/**
 * Failures in indexer reads: an indexer that cannot serve the query, cannot be reached, is behind, or answers with
 * something ensforge cannot read. The same classes and guards as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
export * from "../IndexerError.ts"
