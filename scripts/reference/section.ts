import * as Arr from "effect/Array"

import type { Api, Section, Side } from "./model.ts"

/** The two outputs: MDX for the docs site, plain Markdown for `ai-docs/reference`. */
export type Flavor = "mdx" | "md"

/** What rendering needs besides the model: the output flavor and the link to an API's source. */
export interface RenderContext {
  readonly flavor: Flavor
  readonly sourceUrl: (api: Api) => string
}

/**
 * Escapes the characters MDX reads as JSX or expressions (`{`, `}`, `<`) outside code spans and fences. Markdown
 * text passes through.
 */
export const prose = (text: string, flavor: Flavor): string =>
  flavor === "md"
    ? text
    : text
      .split(/(```[\s\S]*?```|`[^`\n]*`)/u)
      .map((part, index) => index % 2 === 1 ? part : part.replace(/[{}<]/gu, (char) => `\\${char}`))
      .join("")

/** A TypeScript code block. */
export const codeBlock = (code: string): string => `\`\`\`ts\n${code.trim()}\n\`\`\``

/** `Since 1.3.0. Stability: stable.`, from the first declaration that carries them. */
const metaLine = (apis: ReadonlyArray<Api>): string => {
  const since = apis.find((api) => api.tags.since !== null)?.tags.since
  const stability = apis[0]?.tags.stability

  return Arr.join([
    ...(since === undefined || since === null ? [] : [`Since ${since}.`]),
    ...(stability === undefined ? [] : [`Stability: ${stability}.`])
  ], " ")
}

/** The short description, "When to use", details and gotchas of a declaration. */
const descriptionOf = (api: Api, flavor: Flavor): string => {
  const { details, gotchas, short, whenToUse } = api.description

  return Arr.join([
    ...(short === "" ? [] : [prose(short, flavor)]),
    ...(whenToUse === null ? [] : [`**When to use**\n\n${prose(whenToUse, flavor)}`]),
    ...(details === null ? [] : [`**Details**\n\n${prose(details, flavor)}`]),
    ...(gotchas === null ? [] : [`**Gotchas**\n\n${prose(gotchas, flavor)}`])
  ], "\n\n")
}

/** The documented members of an interface or class, one line each, with their defaults. */
const membersOf = (api: Api, side: Side, flavor: Flavor): string => {
  const members = side.members.get(api.apiName) ?? []
  if (members.length === 0) return ""

  return Arr.join(
    members.map(({ description, localName, tags }) =>
      Arr.join([
        `- \`${localName}\`: ${prose(description.short, flavor)}`,
        ...(tags.default === null ? [] : [`Default: \`${tags.default}\`.`]),
        ...(tags.deprecated === null ? [] : [`Deprecated: ${prose(tags.deprecated, flavor)}`])
      ], " ")
    ),
    "\n"
  )
}

/** The examples of a declaration: each title and text, then its code as a plain `ts` block. */
const examplesOf = (api: Api, flavor: Flavor): ReadonlyArray<string> =>
  api.examples.map(({ body, code, title }) =>
    Arr.join([
      `**Example** (${prose(title, flavor)})`,
      ...(body === null ? [] : [prose(body, flavor)]),
      codeBlock(code)
    ], "\n\n")
  )

/** The declarations' signatures, members, examples, namespace types, see-also lines and source links. */
const technicalOf = (side: Side, context: RenderContext): string => {
  const { flavor } = context
  const signatures = side.declarations.flatMap((api) =>
    api.signature === null || api.signature === "" ? [] : [api.signature]
  )
  const types = side.types.map((type) =>
    Arr.join(
      [
        `#### ${type.apiName}`,
        descriptionOf(type, flavor),
        ...(type.signature === null ? [] : [codeBlock(type.signature)]),
        membersOf(type, side, flavor)
      ].filter((block) => block !== ""),
      "\n\n"
    )
  )
  const see = side.declarations.flatMap((api) => api.see.map(({ text }) => `See: ${prose(text, flavor)}`))
  const sources = side.declarations.map((api) => `[Source](${context.sourceUrl(api)})`)

  return Arr.join(
    [
      ...(signatures.length === 0 ? [] : [codeBlock(Arr.join(signatures, "\n\n"))]),
      ...side.declarations.map((api) => membersOf(api, side, flavor)),
      ...side.declarations.flatMap((api) => examplesOf(api, flavor)),
      ...types,
      ...see,
      Arr.join(Arr.dedupe(sources), " · ")
    ].filter((block) => block !== ""),
    "\n\n"
  )
}

/** The description of a side: its first declaration's, the one a type and value of one name share. */
const proseOf = (side: Side, flavor: Flavor): string =>
  side.declarations[0] === undefined ? "" : descriptionOf(side.declarations[0], flavor)

/** The deprecation notice of a side, as a callout on the site. */
const deprecationOf = (side: Side, flavor: Flavor): string => {
  const deprecated = side.declarations.find((api) => api.tags.deprecated !== null)?.tags.deprecated
  if (deprecated === undefined || deprecated === null) return ""

  return flavor === "mdx"
    ? `<Callout type="warn">Deprecated: ${prose(deprecated, flavor)}</Callout>`
    : `> Deprecated: ${deprecated}`
}

/** A tab of the Promise/Effect pair on the site, or a labelled block in Markdown. */
const tab = (label: "Promise" | "Effect", body: string, flavor: Flavor): string =>
  flavor === "mdx" ? `<Tab value="${label}">\n\n${body}\n\n</Tab>` : `**${label} API**\n\n${body}`

/**
 * One name of a module: a `###` heading, its since and stability, its description, then its signatures, examples
 * and source. A name in both sdk APIs shows the description once when the two agree and the rest in Promise and
 * Effect tabs; a name in one API shows once, labelled with its API when the module has both (`paired`).
 */
export const renderSection = (section: Section, context: RenderContext, paired: boolean): string => {
  const { flavor } = context
  const first = section.api ?? section.effect
  if (first === undefined) return ""

  const heading = [`### ${section.name}`, metaLine(first.declarations), deprecationOf(first, flavor)]
  if (section.api === undefined || section.effect === undefined) {
    const label = !paired
      ? []
      : section.effect === undefined
      ? ["Only in the Promise API."]
      : ["Only in the Effect API."]

    return Arr.join(
      [...heading, ...label, proseOf(first, flavor), technicalOf(first, context)].filter((block) => block !== ""),
      "\n\n"
    )
  }

  const promiseProse = proseOf(section.api, flavor)
  const effectProse = proseOf(section.effect, flavor)
  // Most Effect TSDoc only points at the Promise API ("…; see `X` in the Promise API"): the Promise prose is then the
  // shared description, and the Effect tab says how the Effect form differs instead of repeating the pointer.
  const effectDoc = section.effect.declarations[0]?.description
  const pointer = effectDoc !== undefined && effectDoc.short.includes("in the Promise API")
    && effectDoc.details === null && effectDoc.gotchas === null && effectDoc.whenToUse === null
  const shared = pointer || promiseProse === effectProse
  const effectNote = "An `Effect` that needs the `Ensforge` service; it fails in the error channel with the same " +
    "errors, and interrupting it cancels the work."
  const body = (side: Side, text: string) =>
    Arr.join([...(shared ? [] : [text]), technicalOf(side, context)].filter((block) => block !== ""), "\n\n")
  const tabs = [
    tab("Promise", body(section.api, promiseProse), flavor),
    tab("Effect", Arr.join([...(pointer ? [effectNote] : []), body(section.effect, effectProse)], "\n\n"), flavor)
  ]

  return Arr.join(
    [
      ...heading,
      ...(shared ? [promiseProse] : []),
      flavor === "mdx" ? `<Tabs items={["Promise", "Effect"]}>\n\n${Arr.join(tabs, "\n\n")}\n\n</Tabs>` : tabs
    ].flat().filter((block) => block !== ""),
    "\n\n"
  )
}
