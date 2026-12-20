---
"@ensforge/sdk": minor
---

`Wrapper` holds the ENSv1 NameWrapper's fuses by name and turns fuse names into masks and back. It replaces 1.2's `Fuse` module.

- `Fuse.Name` is `Wrapper.Fuse`, and `Wrapper.fuses` is the table of single fuses.
- `Fuse.from(names)` is `Wrapper.encodeFuses(names)`. It returns a `Result` and fails with `InputError` (`InvalidFuses`) for an unknown name. `Wrapper.encodeFusesUnsafe` throws it.
- `Fuse.has(mask, name)` is `Wrapper.hasFuse`. It is dual and takes one name or several.
- `Fuse.decode(mask)` is `Wrapper.decodeFuses(mask)`. It lists the burned fuses by name instead of returning a record.
