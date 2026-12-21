import { cn } from "../../../../lib/cn.ts"

/**
 * Pretty-printed JSON with token colours from the site's code theme. A small tokenizer instead
 * of Shiki: the output is JSON we produced ourselves, and Shiki in the browser would cost more
 * than the whole playground.
 */

const token = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g

function highlight(source: string) {
  // A token carries its offset in the source, which keys it among its siblings.
  const parts: Array<{ readonly text: string; readonly kind?: string; readonly at?: number }> = []
  let last = 0

  for (const match of source.matchAll(token)) {
    const index = match.index
    if (index > last) parts.push({ text: source.slice(last, index) })

    const [whole, string, colon, literal, number] = match
    if (string !== undefined) {
      parts.push({ text: string, kind: colon ? "key" : "string", at: index })
      if (colon) parts.push({ text: colon })
    } else if (literal !== undefined) {
      parts.push({ text: literal, kind: literal === "null" ? "null" : "literal", at: index })
    } else if (number !== undefined) {
      parts.push({ text: number, kind: "number", at: index })
    } else {
      parts.push({ text: whole })
    }

    last = index + whole.length
  }

  if (last < source.length) parts.push({ text: source.slice(last) })

  return parts
}

export function JsonView({
  value,
  className
}: {
  readonly value: unknown
  readonly className?: string
}) {
  const source = JSON.stringify(value, null, 2) ?? "undefined"

  return (
    <pre className={cn("ens-json font-mono text-[12.5px] leading-[1.7]", className)}>
      <code>
        {highlight(source).map((part) =>
          part.kind ? <span key={part.at} data-token={part.kind}>{part.text}</span> : part.text
        )}
      </code>
    </pre>
  )
}
