export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** `isStale`＝取得が止まっていて古い値。`limits` が空＝読めない。 */
export type Codex = { limits: Limit[]; isStale: boolean }

declare module 'claude-code' {
  interface PluginState {
    'usage-bars': { limits: Shaped<Limit[]>; codex: Shaped<Codex | null> }
  }
}
