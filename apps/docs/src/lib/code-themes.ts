import type { Theme } from "@pierre/highlights/core"
import zedGithubLightDefault from "@pierre/highlights/themes/github-light-default"
import zedVesper from "@pierre/highlights/themes/vesper"
import githubLightDefault from "@shikijs/themes/github-light-default"
import vesper from "@shikijs/themes/vesper"
import type { ThemeRegistration } from "shiki"

// Two engines draw the same themes: Shiki for the landing page's snippets, and Highlights (Fumadocs 17's highlighter,
// which reads Zed themes) for code in MDX. Each pair below must keep the same colors.

/**
 * Vesper: near-monochrome with mint strings and peach accents, a close match for the zinc
 * surfaces and emerald ring. Pure white is softened to zinc-200 so code doesn't glare.
 */
export const ensforgeDark: ThemeRegistration = {
  ...vesper,
  name: "ensforge-dark",
  colors: {
    ...vesper.colors,
    "editor.background": "#111113",
    "editor.foreground": "#e4e4e7"
  },
  // Vesper's comment grey is lightened to #82828c, 5:1 on the code background, the WCAG AA minimum for small text
  // being 4.5:1.
  colorReplacements: {
    "#fff": "#e4e4e7",
    "#ffffff": "#e4e4e7",
    "#8b8b8b94": "#82828c"
  }
}

/** GitHub Light Default on the site's zinc-50 card surface. */
export const ensforgeLight: ThemeRegistration = {
  ...githubLightDefault,
  name: "ensforge-light",
  colors: {
    ...githubLightDefault.colors,
    "editor.background": "#fafafa"
  }
}

const darkReplacements: Record<string, string> = { "#fff": "#e4e4e7", "#ffffff": "#e4e4e7", "#8b8b8b94": "#82828c" }

/** {@link ensforgeDark} as a Zed theme, for Highlights. */
export const ensforgeDarkHighlights: Theme = {
  ...zedVesper,
  name: "ensforge-dark",
  style: {
    ...zedVesper.style,
    "editor.background": "#111113",
    "editor.foreground": "#e4e4e7",
    syntax: Object.fromEntries(
      Object.entries(zedVesper.style.syntax ?? {}).map(([scope, setting]) => {
        const settings = typeof setting === "string" ? { color: setting } : setting
        const color = settings.color === undefined ? undefined : darkReplacements[settings.color.toLowerCase()]

        return [scope, color === undefined ? settings : { ...settings, color }]
      })
    )
  }
}

/** {@link ensforgeLight} as a Zed theme, for Highlights. */
export const ensforgeLightHighlights: Theme = {
  ...zedGithubLightDefault,
  name: "ensforge-light",
  style: { ...zedGithubLightDefault.style, "editor.background": "#fafafa" }
}
