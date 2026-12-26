export type Item = { name: string; isDone: boolean }

/** `items`＝作業。`last`＝全部終わってからすること。 */
export type Worklist = { items: Item[]; last: Item[] }

declare module 'claude-code' {
  interface PluginState {
    worklist: { list: Shaped<Worklist | null>; isOpen: boolean }
  }
}
