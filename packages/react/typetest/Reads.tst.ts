import {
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
  type Read,
  RecordsReads,
  RegistrationReads,
  RegistryReads,
  ResolverReads,
  RoleReads,
  WrapperReads
} from "@ensforge/react"
import type { Indexer as PromiseIndexer } from "@ensforge/sdk"
import type {
  AgentRegistration,
  Approval,
  Dns,
  Event,
  Hca,
  HcaGovernance,
  HcaSession,
  Indexer,
  Migration,
  Name,
  Permission,
  Plan,
  PrimaryName,
  Records,
  Registration,
  Registry,
  Resolver,
  Role,
  Wrapper
} from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

// The `Read` an sdk Effect read becomes: the options of its non-strict overload (`Parameters` takes the last), what it
// succeeds and fails with. An optional options object is required here: `undefined` options disable a hook.
type ReadOf<F extends (options: any) => Effect.Effect<any, any, any>> = Read.Read<
  Exclude<Parameters<F>[0], undefined>,
  Effect.Success<ReturnType<F>>,
  Effect.Error<ReturnType<F>>
>

describe("Read definitions", () => {
  it("take, return and fail with what their sdk function does", () => {
    expect(AgentRegistrationReads.verify).type.toBe<ReadOf<typeof AgentRegistration.verify>>()
    expect(AgentRegistrationReads.get).type.toBe<ReadOf<typeof AgentRegistration.get>>()
    expect(ApprovalReads.getOperator).type.toBe<ReadOf<typeof Approval.getOperator>>()
    expect(ApprovalReads.getToken).type.toBe<ReadOf<typeof Approval.getToken>>()
    expect(ApprovalReads.getDelegate).type.toBe<ReadOf<typeof Approval.getDelegate>>()
    expect(DnsReads.getStatus).type.toBe<ReadOf<typeof Dns.getStatus>>()
    expect(DnsReads.getProof).type.toBe<ReadOf<typeof Dns.getProof>>()
    expect(DnsReads.getOffchainResolver).type.toBe<ReadOf<typeof Dns.getOffchainResolver>>()
    expect(DnsReads.getRecords).type.toBe<ReadOf<typeof Dns.getRecords>>()
    expect(DnsReads.diagnose).type.toBe<ReadOf<typeof Dns.diagnose>>()
    expect(EventReads.get).type.toBe<ReadOf<typeof Event.get>>()
    expect(HcaReads.get).type.toBe<ReadOf<typeof Hca.get>>()
    expect(HcaReads.verify).type.toBe<ReadOf<typeof Hca.verify>>()
    expect(HcaReads.predictAddress).type.toBe<ReadOf<typeof Hca.predictAddress>>()
    expect(HcaReads.getDeposit).type.toBe<ReadOf<typeof Hca.getDeposit>>()
    expect(HcaReads.getUpgrade).type.toBe<ReadOf<typeof Hca.getUpgrade>>()
    expect(HcaGovernanceReads.get).type.toBe<ReadOf<typeof HcaGovernance.get>>()
    expect(HcaSessionReads.getStatus).type.toBe<ReadOf<typeof HcaSession.getStatus>>()
    expect(HcaSessionReads.checkCalls).type.toBe<ReadOf<typeof HcaSession.checkCalls>>()
    expect(IndexerReads.getName).type.toBe<ReadOf<typeof Indexer.getName>>()
    expect(IndexerReads.getNamesForAddress).type.toBe<ReadOf<typeof Indexer.getNamesForAddress>>()
    expect(IndexerReads.getSubnames).type.toBe<ReadOf<typeof Indexer.getSubnames>>()
    expect(IndexerReads.getHistory).type.toBe<ReadOf<typeof Indexer.getHistory>>()
    expect(IndexerReads.getEvents).type.toBe<ReadOf<typeof Indexer.getEvents>>()
    expect(IndexerReads.search).type.toBe<ReadOf<typeof Indexer.search>>()
    expect(IndexerReads.lookup).type.toBe<ReadOf<typeof Indexer.lookup>>()
    expect(IndexerReads.getNamesByExpiry).type.toBe<ReadOf<typeof Indexer.getNamesByExpiry>>()
    expect(IndexerReads.getPrimaryName).type.toBe<ReadOf<typeof Indexer.getPrimaryName>>()
    expect(IndexerReads.getRecords).type.toBe<ReadOf<typeof Indexer.getRecords>>()
    expect(IndexerReads.getPermissions).type.toBe<ReadOf<typeof Indexer.getPermissions>>()
    expect(IndexerReads.getRegistry).type.toBe<ReadOf<typeof Indexer.getRegistry>>()
    expect(IndexerReads.getRegistryLabels).type.toBe<ReadOf<typeof Indexer.getRegistryLabels>>()
    expect(IndexerReads.getResolver).type.toBe<ReadOf<typeof Indexer.getResolver>>()
    expect(IndexerReads.getResolverLinks).type.toBe<ReadOf<typeof Indexer.getResolverLinks>>()
    expect(IndexerReads.getResolverRoles).type.toBe<ReadOf<typeof Indexer.getResolverRoles>>()
    expect(IndexerReads.getResolvers).type.toBe<ReadOf<typeof Indexer.getResolvers>>()
    expect(IndexerReads.getNamespace).type.toBe<ReadOf<typeof Indexer.getNamespace>>()
    expect(MigrationReads.get).type.toBe<ReadOf<typeof Migration.get>>()
    expect(NameReads.get).type.toBe<ReadOf<typeof Name.get>>()
    expect(NameReads.getLocation).type.toBe<ReadOf<typeof Name.getLocation>>()
    expect(NameReads.getLabel).type.toBe<ReadOf<typeof Name.getLabel>>()
    expect(PermissionReads.check).type.toBe<ReadOf<typeof Permission.check>>()
    expect(PermissionReads.get).type.toBe<ReadOf<typeof Permission.get>>()
    expect(PermissionReads.explain).type.toBe<ReadOf<typeof Permission.explain>>()
    expect(PlanReads.preview).type.toBe<ReadOf<typeof Plan.preview>>()
    expect(PrimaryNameReads.get).type.toBe<ReadOf<typeof PrimaryName.get>>()
    expect(RecordsReads.get).type.toBe<ReadOf<typeof Records.get>>()
    expect(RecordsReads.getAddress).type.toBe<ReadOf<typeof Records.getAddress>>()
    expect(RecordsReads.getText).type.toBe<ReadOf<typeof Records.getText>>()
    expect(RecordsReads.getContentHash).type.toBe<ReadOf<typeof Records.getContentHash>>()
    expect(RecordsReads.getAvatar).type.toBe<ReadOf<typeof Records.getAvatar>>()
    expect(RecordsReads.getHeader).type.toBe<ReadOf<typeof Records.getHeader>>()
    expect(RegistrationReads.isAvailable).type.toBe<ReadOf<typeof Registration.isAvailable>>()
    expect(RegistrationReads.getPrice).type.toBe<ReadOf<typeof Registration.getPrice>>()
    expect(RegistrationReads.getRenewalPrice).type.toBe<ReadOf<typeof Registration.getRenewalPrice>>()
    expect(RegistrationReads.getParameters).type.toBe<ReadOf<typeof Registration.getParameters>>()
    expect(RegistrationReads.getCommitmentStatus).type.toBe<ReadOf<typeof Registration.getCommitmentStatus>>()
    expect(RegistryReads.get).type.toBe<ReadOf<typeof Registry.get>>()
    expect(ResolverReads.get).type.toBe<ReadOf<typeof Resolver.get>>()
    expect(ResolverReads.getLink).type.toBe<ReadOf<typeof Resolver.getLink>>()
    expect(ResolverReads.resolve).type.toBe<ReadOf<typeof Resolver.resolve>>()
    expect(ResolverReads.getRecordCopy).type.toBe<ReadOf<typeof Resolver.getRecordCopy>>()
    expect(RoleReads.get).type.toBe<ReadOf<typeof Role.get>>()
    expect(WrapperReads.getFuses).type.toBe<ReadOf<typeof Wrapper.getFuses>>()
  })

  it("take an empty options object for a read without options", () => {
    expect(IndexerReads.getStatus).type.toBe<
      Read.Read<
        PromiseIndexer.Query.GetStatus,
        Effect.Success<ReturnType<typeof Indexer.getStatus>>,
        Effect.Error<
          ReturnType<typeof Indexer.getStatus>
        >
      >
    >()
  })
})
