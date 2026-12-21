/**
 * @title Explaining a failed DNS import
 *
 * When `Dns.getStatus` answers `proof-invalid`, show which DNSSEC record set
 * ENS's oracle refuses, and why.
 */
import { Dns, type Ensforge } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Nothing is written: the oracle verifies each prefix of the proof.
  const report = await Dns.diagnose(ens, { name })

  return {
    // `valid`, `proof-invalid` or `record-missing`.
    verdict: report.verdict,
    // Each zone from the root down, with whether the oracle verified it.
    zones: report.zones.map((zone) => ({ zone: zone.zone, verified: zone.verified })),
    // The first refused set, such as an expired signature on `com`.
    problem: report.problem === null ? null : `${report.problem.zone} ${report.problem.type}: ${report.problem.detail}`
  }
}
