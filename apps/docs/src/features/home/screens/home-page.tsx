import { Container, Section, SectionHeader } from "../../../components/marketing/section.tsx"
import type { HighlightedSnippets } from "../model/highlight.ts"

import { Closing } from "../components/closing.tsx"
import { Hero } from "../components/hero.tsx"
import { HowItFits } from "../components/how-it-fits/how-it-fits.tsx"
import { Packages } from "../components/packages.tsx"
import { Playground } from "../components/playground/playground.tsx"

/**
 * Home: what ensforge is (hero), which packages exist, how it sits between an app and ENS, a
 * playground running real reads, and where to start. Each block answers the next question a
 * new reader has.
 */
export function HomePage({ code }: { readonly code: HighlightedSnippets }) {
  return (
    <div className="ens-home">
      <Hero />
      <Packages />
      <HowItFits />
      <Section id="playground">
        <Container className="max-w-[1400px] py-24 md:py-32">
          <SectionHeader
            index="02"
            eyebrow="Playground"
            title="Read ENS from your browser."
            lede="Real calls to Ethereum mainnet with @ensforge/sdk. Pick a name, press Run, and see the value, the JSON and the code that fetched it."
            wide
          />
          <div className="mt-12" data-reveal>
            <Playground code={code} />
          </div>
        </Container>
      </Section>
      <Closing />
    </div>
  )
}
