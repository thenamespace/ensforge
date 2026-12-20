---
"@ensforge/sdk": patch
---

`Role.grant` of an admin role at a WrapperRegistry's root fails with `AuthorizationError` (`CannotGrantRoles`) before signing. The registry never grants admin roles there, whoever holds them. Before, only the simulation caught it.
