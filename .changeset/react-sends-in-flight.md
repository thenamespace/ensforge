---
"@ensforge/react": patch
---

Fix sends in flight: a write hook keeps showing its send when the provider gets another client, and a send goes on and settles with its own outcome when the provider unmounts. Before, the state went back to `idle`, and the send could fail between two steps.
