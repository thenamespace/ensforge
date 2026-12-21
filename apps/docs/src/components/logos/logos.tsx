import { BrandLogo, type LogoProps } from "./brand-logo.tsx"
import { glyphs, reactOrbits } from "./glyphs.ts"

export function EnsforgeLogo(props: LogoProps) {
  return <BrandLogo glyph={glyphs.ensforge} {...props} />
}

export function SdkLogo(props: LogoProps) {
  return <BrandLogo glyph={glyphs.sdk} {...props} />
}

export function ContractsLogo(props: LogoProps) {
  return <BrandLogo glyph={glyphs.contracts} {...props} />
}

export function ReactLogo(props: LogoProps) {
  return <BrandLogo glyph={glyphs.react} outline={reactOrbits} {...props} />
}

/**
 * `@ensforge/testing`: the anvil of the ensforge mark, where apps are tried before they ship. It has no glyph of its
 * own; the brand glyphs are final.
 */
export function TestingLogo(props: LogoProps) {
  return <BrandLogo glyph={glyphs.ensforge} {...props} />
}
