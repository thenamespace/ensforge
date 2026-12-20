// A profile hook: a name's state and its address.
import { useAddress, useName } from "@ensforge/react"

export const useProfile = (name: string) => [useName({ name }), useAddress({ name })] as const
