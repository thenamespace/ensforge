# Fuzz lane

`pnpm test:fuzz` runs the Vitest project `@ensforge/sdk/fuzz` on the `Mainnet` devnet. It needs anvil 1.10.1, like
the chain tests. `pnpm test` and CI's Unit and Chain jobs never run it: the project exists only when `ENSFORGE_FUZZ=on`,
which the script sets. The default budget takes about 30 s.

## What runs

- `properties/`: ensforge's pure code against what the contracts compute, for random inputs. DNS encoding and
  namehash against the Universal Resolver's `findResolver`, registration commitments and the register plan against
  the ETHRegistrar, role bitmaps against `hasRoles`, fuses against `allFusesBurned`, and HCA session hashes and
  signatures against the `sessionHashes` harness.
- `sequences/sequences.fuzz.test.ts`: random sequences of ensforge writes by three actors, with time jumps around
  expiry and grace. Each sequence runs in a reverted snapshot, after two setup registrations that shrinking and the
  corpus leave out. Every write's outcome
  must match the model in `model/` and `commands/`, and every failure must be a typed ensforge error. After each
  command, three invariants are checked (`invariants/`):
  - `Name.get`, `Records.getText` and `PrimaryName.get` equal the model.
  - `Permission.check` allows a sampled operation exactly when simulating its write succeeds.
  - `Migration.get` reports `eligible` exactly when simulating the migration succeeds.
- `sequences/corpus.fuzz.test.ts`: replays every sequence in `corpus/`.
- `differential/`: ensforge against viem's ENS actions over every seeded fixture: the ETH address, the `url` text and
  the primary name of each address the fixtures record. `documented.ts` lists each known difference and its reason.
  The test fails on a difference that is not listed, and on a listed one that no longer occurs.

## Budget

| Variable                 | Default    | What it sets                                             |
| ------------------------ | ---------- | -------------------------------------------------------- |
| `ENSFORGE_FUZZ_SEED`     | `20261220` | The seed of every run. `random` picks one and prints it. |
| `ENSFORGE_FUZZ_RUNS`     | `60`       | Sequences per run                                        |
| `ENSFORGE_FUZZ_LENGTH`   | `30`       | The longest generated sequence                           |
| `ENSFORGE_PROPERTY_RUNS` | `50`       | Inputs per property                                      |

For example: `ENSFORGE_FUZZ_SEED=random ENSFORGE_FUZZ_RUNS=500 pnpm test:fuzz`.

## When a sequence fails

The run shrinks the sequence and saves it to `corpus/<hash>.json`, with the seed and the failure. Find the cause:

- An ensforge bug: fix it in `src/`, add a regression test to the normal suites, and commit the corpus entry.
- A gap in the model: fix the model and commit the corpus entry, so the sequence keeps being replayed.

## Limits

- The names property generates no `[labelhash]` labels. The contracts' NameCoder hashes an encoded label as its
  bracketed text, while ensforge and viem read it as the hash. So no DNS encoding of an unknown label reaches its node
  on chain.
- The permission oracle skips answers `Permission.check` cannot give (`allowed: null`) and operations that do not
  apply to the name, such as `manageSubnames` on an ENSv2 name.
