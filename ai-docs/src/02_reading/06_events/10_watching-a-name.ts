/**
 * @title Keeping a screen up to date
 *
 * Watch a name and update what the screen shows when its state, records or
 * primary name change. The watch reads again only what each event changed.
 */
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = (ens: Ensforge.Ensforge, name: string) =>
  new Promise<Name.Change<{ readonly texts: ReadonlyArray<"url"> }>>((resolve, reject) => {
    const unwatch = Name.watch(ens, {
      name,
      records: { texts: ["url"] },
      onChange: (change) => {
        // The first change is the state when the watch starts, with nothing
        // in `changed`. Later ones list what changed, such as `owner` or
        // `records`, and carry the events behind it.
        console.log(change.blockNumber, change.changed, change.state.owner, change.records?.texts.url)

        // A component would keep watching and call `unwatch` when it
        // unmounts. This example stops after the first state.
        unwatch()
        resolve(change)
      },
      // A failed read comes here, and the watch reads the same blocks again
      // after `pollingInterval`. Without `onError`, failures are dropped.
      // This example gives up at the first one.
      onError: (error) => {
        unwatch()
        reject(error)
      }
    })
  })
