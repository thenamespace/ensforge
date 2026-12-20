/**
 * Hooks that list names, subnames and events from the indexer, page by page.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseIndexer from "@ensforge/sdk/Indexer"
import type * as IndexerModel from "@ensforge/sdk/IndexerModel"

import * as IndexerReads from "./IndexerReads.ts"
import { type InfiniteReadConfig, type InfiniteReadResult, useInfiniteRead } from "./InfiniteRead.ts"

/**
 * Lists the names an address owns, manages or resolves to, page by page.
 *
 * @see `Indexer.getNamesForAddress`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useNamesForAddress = (
  options: Omit<PromiseIndexer.getNamesForAddress.Parameters, "cursor"> | undefined,
  config?: InfiniteReadConfig | undefined
): InfiniteReadResult<
  IndexerModel.Page<IndexerModel.AddressName>,
  IndexerModel.AddressName,
  EnsforgeError.EnsforgeError
> => useInfiniteRead(IndexerReads.getNamesForAddress, options, config)

/**
 * Lists a name's subnames, page by page.
 *
 * @see `Indexer.getSubnames`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSubnames = (
  options: Omit<PromiseIndexer.getSubnames.Parameters, "cursor"> | undefined,
  config?: InfiniteReadConfig | undefined
): InfiniteReadResult<IndexerModel.Page<IndexerModel.Subname>, IndexerModel.Subname, EnsforgeError.EnsforgeError> =>
  useInfiniteRead(IndexerReads.getSubnames, options, config)

/**
 * Lists the events of a name, an address or a contract, page by page (newest first by default).
 *
 * @see `Indexer.getHistory`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useNameHistory = (
  options: Omit<PromiseIndexer.getHistory.Parameters, "cursor"> | undefined,
  config?: InfiniteReadConfig | undefined
): InfiniteReadResult<
  IndexerModel.Page<IndexerModel.IndexedEvent>,
  IndexerModel.IndexedEvent,
  EnsforgeError.EnsforgeError
> => useInfiniteRead(IndexerReads.getHistory, options, config)
