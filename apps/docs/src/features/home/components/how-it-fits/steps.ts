export interface Note {
  /** Point on the plate's top face, in plate units (0..SIZE). */
  readonly at: readonly [number, number]
  readonly label: string
  readonly side: "left" | "right"
}

/** One step of "How ensforge fits in": a plate of the stack, with its text and annotations. */
export interface Step {
  readonly id: string
  readonly label: string
  readonly title: string
  readonly body: string
  readonly notes: ReadonlyArray<Note>
}

export const steps: ReadonlyArray<Step> = [
  {
    id: "app",
    label: "Your app",
    title: "Call it from anywhere",
    body:
      "A server, a browser, a React component or an Effect program. You ask for a name's address and get a typed value back, or null when it has none.",
    notes: [
      { at: [40, 190], label: "Promises or\nEffect", side: "left" },
      { at: [190, 50], label: "React\nhooks", side: "right" }
    ]
  },
  {
    id: "client",
    label: "The client",
    title: "One client, on viem",
    body:
      "Ensforge.make takes the chain ENS lives on and your viem transports. It reads every chain names live on; add a wallet only when you write.",
    notes: [
      { at: [40, 182], label: "Your viem\ntransports", side: "left" },
      { at: [190, 60], label: "Wallet for\nwrites", side: "right" }
    ]
  },
  {
    id: "actions",
    label: "Actions",
    title: "Actions that know ENS",
    body:
      "Each action normalizes the name, finds the right contract and decodes the answer. Reads batch together; writes become plans you can preview before sending.",
    notes: [
      { at: [40, 175], label: "Batched\nreads", side: "left" },
      { at: [200, 120], label: "Plans for\nwrites", side: "right" }
    ]
  },
  {
    id: "ens",
    label: "ENS underneath",
    title: "No special cases in your code",
    body:
      "ENSv1 or ENSv2, wrapped or not, on-chain or off-chain through CCIP-Read: ensforge works it out, so your code never branches on it.",
    notes: [
      { at: [50, 160], label: "ENSv1 and ENSv2\nregistries", side: "left" },
      { at: [190, 40], label: "Resolvers and\ngateways", side: "right" }
    ]
  }
]
