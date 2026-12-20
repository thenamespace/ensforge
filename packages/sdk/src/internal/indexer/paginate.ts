import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

import type * as IndexerModel from "../../IndexerModel.ts"

/**
 * Every page of a list as an async iterable, following `cursor`. Each page loads after the previous one is consumed.
 *
 * @internal
 */
export const iterate = <O extends object, A>(
  load: (options: NoInfer<O> & { readonly cursor?: string | undefined }) => Promise<IndexerModel.Page<A>>,
  options: O & { readonly cursor?: string | undefined }
): AsyncIterable<IndexerModel.Page<A>> => ({
  async *[Symbol.asyncIterator]() {
    let cursor = options.cursor
    for (;;) {
      // Each page needs the previous page's cursor, so they load one at a time.
      // oxlint-disable-next-line no-await-in-loop
      const page = await load({ ...options, cursor })
      yield page
      if (!page.hasMore || page.cursor === null) return

      cursor = page.cursor
    }
  }
})

/**
 * Every page of a list as a stream, following `cursor`.
 *
 * @internal
 */
export const stream = <O extends object, A, E, R>(
  load: (options: NoInfer<O> & { readonly cursor?: string | undefined }) => Effect.Effect<IndexerModel.Page<A>, E, R>,
  options: O & { readonly cursor?: string | undefined }
): Stream.Stream<IndexerModel.Page<A>, E, R> =>
  Stream.paginate(options.cursor, (cursor) =>
    Effect.map(load({ ...options, cursor }), (page) =>
      [
        [page],
        !page.hasMore || page.cursor === null ? Option.none() : Option.some<string | undefined>(page.cursor)
      ] as const))
