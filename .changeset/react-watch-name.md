---
"@ensforge/react": minor
---

`useWatchName` watches a name with `Name.watch` and returns its latest change. Each change also refreshes the cached chain reads of the name and of the accounts that held it, so `useName`, `useRecords` and `usePrimaryName` show it too. Components watching a name with the same options share one watch.
