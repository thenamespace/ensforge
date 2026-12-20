---
"@ensforge/sdk": patch
---

NameWrapper fuse masks stay unsigned 32-bit numbers when a name burned bit 31 (`0x80000000`, an unnamed parent-controlled fuse). `Wrapper.getFuses` reports that bit in `unknownFuses` as `2147483648`, not a negative number. `Wrapper.setChildFuses` no longer refuses a new expiry on an emancipated subname that burned the bit with `FuseBurned`.

`Wrapper.wrap` and `Subname.create` under a wrapped parent refuse a label the NameWrapper cannot store with `InputError` (`InvalidName`), before signing: a label over 255 bytes, or for `Wrapper.wrap` any label known only by its hash (`[labelhash]`). Before, a long label reverted with `LabelTooLong`, and `Wrapper.wrap` with an encoded parent label planned a wrap of another name.
