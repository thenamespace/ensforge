/**
 * @title Caching reads in the application
 *
 * ensforge reads the chain on every call. Cache what your pages show under
 * `Ensforge.cacheKey`, so two accounts never share an answer, and drop the
 * names a write touched once it is sent.
 */
import { Ensforge, Name, Records, type Write } from "@ensforge/sdk"

type Profile = Awaited<ReturnType<typeof readProfile>>

const readProfile = (ens: Ensforge.Ensforge, name: string) =>
  Records.get(ens, { name, texts: ["avatar", "description"], addresses: ["eth"] })

// Answers by `<cacheKey>|<name>`. The Promise is stored, so callers that ask
// at the same time share one request.
const profiles = new Map<string, { readonly expiresAt: number; readonly profile: Promise<Profile> }>()
const lifetime = 60_000

export const getProfile = (ens: Ensforge.Ensforge, input: string): Promise<Profile> => {
  // Normalize first, so `Nick.ETH` and `nick.eth` share an entry. This throws
  // `InputError` (`InvalidName`) for a name that cannot be normalized.
  const name = Name.normalizeUnsafe(input)
  // The key changes with the chain, the signer's account and the indexer.
  const key = `${Ensforge.cacheKey(ens)}|${name}`

  const cached = profiles.get(key)
  if (cached !== undefined && cached.expiresAt > Date.now()) return cached.profile

  const profile = readProfile(ens, name)
  profiles.set(key, { expiresAt: Date.now() + lifetime, profile })
  // A failed read is not kept.
  profile.catch(() => profiles.delete(key))

  return profile
}

// Call after `Write.send` resolves. `plan.touches` lists the names whose
// records, resolver or owner the write changed. Their subnames go too, since a
// parent's resolver can answer for them. A plan without `touches` drops all.
export const forgetAfterSend = (result: Write.Write.Result<unknown>): void => {
  const touched = result.plan.touches?.names
  for (const key of profiles.keys()) {
    const name = key.slice(key.indexOf("|") + 1)
    if (touched === undefined || touched.some((t) => name === t || name.endsWith(`.${t}`))) profiles.delete(key)
  }
}

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const first = await getProfile(ens, name)
  // Served from the cache: no request.
  const second = await getProfile(ens, name)

  return { description: first.texts.description, cached: first === second }
}
