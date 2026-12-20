---
"@ensforge/sdk": patch
---

`Name.dnsDecode` reads a label that text cannot carry as `[labelhash]`, the hash of its bytes, as ENS's contracts do. Such a label contains a dot, has a bracket outside an encoded label, or is not UTF-8. A label with a dot used to fail, and the others read back as text that names a different label.
