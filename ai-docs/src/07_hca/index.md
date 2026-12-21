## Hidden contract accounts

A hidden contract account (HCA) is the smart account ENS gives each owner. The owner's wallet controls it, and it
makes calls as `msg.sender` for the owner: one atomic execution for many calls, sponsored gas, or prompt-free writes
with a session key. Each topic below has its own guide.
