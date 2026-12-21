import { assert, describe, it } from "@effect/vitest"
import * as AgentRegistrationReads from "@ensforge/react/AgentRegistrationReads"
import * as ApprovalReads from "@ensforge/react/ApprovalReads"
import * as DnsReads from "@ensforge/react/DnsReads"
import * as EventReads from "@ensforge/react/EventReads"
import * as HcaGovernanceReads from "@ensforge/react/HcaGovernanceReads"
import * as HcaReads from "@ensforge/react/HcaReads"
import * as HcaSessionReads from "@ensforge/react/HcaSessionReads"
import * as IndexerReads from "@ensforge/react/IndexerReads"
import * as MigrationReads from "@ensforge/react/MigrationReads"
import * as NameReads from "@ensforge/react/NameReads"
import * as PermissionReads from "@ensforge/react/PermissionReads"
import * as PlanReads from "@ensforge/react/PlanReads"
import * as PrimaryNameReads from "@ensforge/react/PrimaryNameReads"
import * as Read from "@ensforge/react/Read"
import * as RecordsReads from "@ensforge/react/RecordsReads"
import * as RegistrationReads from "@ensforge/react/RegistrationReads"
import * as RegistryReads from "@ensforge/react/RegistryReads"
import * as ResolverReads from "@ensforge/react/ResolverReads"
import * as RoleReads from "@ensforge/react/RoleReads"
import * as WrapperReads from "@ensforge/react/WrapperReads"
import { Ensforge } from "@ensforge/sdk/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Tracer from "effect/Tracer"
import { custom } from "viem"
import { mainnet } from "viem/chains"

const modules: ReadonlyArray<object> = [
  AgentRegistrationReads,
  ApprovalReads,
  DnsReads,
  EventReads,
  HcaGovernanceReads,
  HcaReads,
  HcaSessionReads,
  IndexerReads,
  MigrationReads,
  NameReads,
  PermissionReads,
  PlanReads,
  PrimaryNameReads,
  RecordsReads,
  RegistrationReads,
  RegistryReads,
  ResolverReads,
  RoleReads,
  WrapperReads
]

// Every read takes options: its run is called with an empty object, which the reads accept until they need a field.
const reads = Arr.flatMap(
  modules,
  (module) =>
    Arr.filter(Object.values(module), (u: unknown): u is Read.Read<object, unknown, unknown> => Read.isRead(u))
)

// A transport that never answers: the reads start, open their span, and wait until they are interrupted.
const client = Ensforge.make({
  chain: mainnet,
  transports: { [mainnet.id]: custom({ request: () => new Promise(() => {}) }) },
  publicRpc: false
})

// The name of the first span `read` opens.
const spanOf = Effect.fnUntraced(function*(read: Read.Read<object, unknown, unknown>) {
  const spans: Array<string> = []
  const tracer = Tracer.make({
    span(options) {
      spans.push(options.name)

      return new Tracer.NativeSpan(options)
    }
  })
  const ens = yield* client
  const fiber = yield* read.run({}).pipe(
    Effect.provideService(Ensforge.Ensforge, ens),
    Effect.provideService(Tracer.Tracer, tracer),
    Effect.forkChild
  )
  yield* Effect.yieldNow
  yield* Fiber.interrupt(fiber)

  return spans[0]
})

describe("Read definitions", () => {
  // Keys are a contract: hydration matches server and browser reads by key, so two reads may never share one.
  it("cover every sdk read, each under its own key", () => {
    assert.strictEqual(reads.length, 66)
    assert.strictEqual(new Set(Arr.map(reads, (read) => read.key)).size, reads.length)
  })

  it.effect("are keyed by the span name of the sdk read they run", () =>
    Effect.gen(function*() {
      const spans = yield* Effect.forEach(reads, spanOf)

      assert.deepStrictEqual(spans, Arr.map(reads, (read) => read.key))
    }))
})
