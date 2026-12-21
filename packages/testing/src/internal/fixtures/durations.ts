import { clockJump } from "./Fixture.ts"

const day = BigInt("86400")

/**
 * Seconds in `count` days.
 */
export const days = (count: bigint): bigint => count * day

/**
 * Registration durations chosen so that, after the build's single clock jump (`clockJump`, 400 days), each name lands
 * in the state its fixture describes. Seeding itself moves the clock by minutes, far inside every margin.
 */
export const durations = {
  /** Still registered after the jump. */
  active: BigInt("5") * BigInt("365") * day,
  /** ENSv1: expired 30 days before the jump, inside the 90-day grace period. */
  v1Grace: clockJump - BigInt("30") * day,
  /** ENSv1: grace ended 10 days before the jump, inside the 21-day premium. */
  v1Premium: clockJump - BigInt("100") * day,
  /** ENSv2: expired 14 days before the jump, inside the 28-day grace period. */
  v2Grace: clockJump - BigInt("14") * day,
  /** ENSv2: grace ended 10 days before the jump, inside the 21-day premium. */
  v2Premium: clockJump - BigInt("38") * day,
  /** The shortest registration: long expired after the jump, grace and premium included. */
  expired: BigInt("28") * day
}
