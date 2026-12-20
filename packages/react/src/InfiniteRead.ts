/**
 * Paged reads, such as a name's subnames or an account's names, loaded page by page.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import { useAtom } from "@effect/atom-react/Hooks"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import { useClient } from "./internal/context.ts"
import { pagesAtom } from "./internal/pagesAtom.ts"
import { errorOf } from "./internal/result.ts"
import type * as Read from "./Read.ts"

/**
 * A page of a paged read: its items, the cursor of the next page (`null` on the last), and whether more remain. The
 * indexer's pages (`IndexerModel.Page`) are pages.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReadPage<Item> {
  readonly items: ReadonlyArray<Item>
  readonly cursor: string | null
  readonly hasMore: boolean
}

/**
 * A read that pages: its options take a `cursor`, and its pages carry `items`, `cursor` and `hasMore`, as
 * `IndexerReads.getSubnames` does.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type PageRead<Options, Item, E> = Read.Read<
  Options & { readonly cursor?: string | undefined },
  ReadPage<Item>,
  E
>

/**
 * Types of `PageRead`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace PageRead {
  /**
   * Any paged read.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Any = PageRead<any, any, any>

  /**
   * The item a paged read lists.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Item<R> = R extends PageRead<infer _O, infer Item, infer _E> ? Item : never
}

/**
 * Settings of `useInfiniteRead`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface InfiniteReadConfig {
  /**
   * Load the list. `undefined` options also disable it.
   *
   * @default true
   */
  readonly enabled?: boolean | undefined
  /** The client to read with instead of the provider's. */
  readonly client?: Ensforge.Ensforge | undefined
}

/**
 * What `useInfiniteRead` returns.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface InfiniteReadResult<Page, Item, E> {
  /** Every page loaded so far. */
  readonly pages: ReadonlyArray<Page>
  /** The items of every page loaded so far, in order. */
  readonly items: ReadonlyArray<Item>
  /** More pages remain. */
  readonly hasMore: boolean
  /** Loads the next page. */
  readonly loadMore: () => void
  /** The first page is loading. */
  readonly isLoading: boolean
  /** A later page is loading. */
  readonly isLoadingMore: boolean
  /** The read's error when a page failed. */
  readonly error: E | undefined
}

const idle: Atom.Writable<Atom.PullResult<never, never>, void> = Atom.writable(
  () => AsyncResult.initial(false),
  () => undefined
)

/**
 * Reads a list page by page, such as a name's subnames or an account's names.
 *
 * **When to use**
 *
 * Use to show "load more" lists and infinite scroll over a paged read, such as `IndexerReads.getSubnames`.
 *
 * **Details**
 *
 * - The first page loads on mount, and `loadMore` loads the next one.
 * - A write that touches the list's name or account, or a listed item, starts it over once the indexer has caught up.
 * - `undefined` options, or `enabled: false`, leave it empty without loading.
 *
 * **Example** (Subnames with "Load more")
 *
 * ```ts
 * import { IndexerReads, useInfiniteRead } from "@ensforge/react"
 * import { createElement, Fragment } from "react"
 *
 * export const Subnames = (props: { readonly name: string }) => {
 *   const { items, hasMore, loadMore } = useInfiniteRead(IndexerReads.getSubnames, { name: props.name })
 *
 *   return createElement(
 *     Fragment,
 *     null,
 *     items.map((item) => createElement("p", { key: item.name }, item.name)),
 *     hasMore && createElement("button", { onClick: loadMore }, "Load more")
 *   )
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useInfiniteRead = <R extends PageRead.Any>(
  read: R,
  options: Omit<Read.Read.Options<R>, "cursor"> | undefined,
  config?: InfiniteReadConfig | undefined
): InfiniteReadResult<Read.Read.Success<R>, PageRead.Item<R>, Read.Read.Error<R>> => {
  const client = useClient(config?.client)
  const atom: Atom.Writable<Atom.PullResult<Read.Read.Success<R>, Read.Read.Error<R>>, void> =
    (config?.enabled ?? true) && options !== undefined
      // `R` is only known to extend `PageRead.Any`, so its page and error types are restored here.
      ? pagesAtom(client, read, options) as Atom.Writable<
        Atom.PullResult<Read.Read.Success<R>, Read.Read.Error<R>>,
        void
      >
      : idle
  const [result, pull] = useAtom(atom)
  const loaded = Option.getOrUndefined(AsyncResult.value(result))
  const pages: ReadonlyArray<Read.Read.Success<R>> = loaded?.items ?? []

  return {
    pages,
    items: Arr.flatMap(pages, (page) => page.items),
    // The pull learns the list ended only on the next pull; the last page says so already. `Indexer.paginate` always
    // emits the first page, even an empty one, so a pull never ends empty.
    hasMore: loaded === undefined ? atom !== idle : !loaded.done && Arr.last(pages).pipe(
      Option.match({ onNone: () => true, onSome: (page) => page.hasMore && page.cursor !== null })
    ),
    loadMore: () => pull(),
    isLoading: AsyncResult.isInitial(result) && result.waiting,
    isLoadingMore: !AsyncResult.isInitial(result) && result.waiting,
    // A pull fails with `NoSuchElementError` only on an empty stream, which a paged read never is.
    error: errorOf(result) as Read.Read.Error<R> | undefined
  }
}
