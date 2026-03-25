export interface BrowserPageState {
  id: string
  title: string
  url: string
  isLoading: boolean
  hasError: boolean
  errorMessage?: string
  /** 页面是否处于挂起（节能）状态，由主进程通过 snapshot 推送 */
  suspended: boolean
}

export interface BrowserInstanceState {
  id: string
  name: string
  cacheDir: string
  pages: BrowserPageState[]
  activePageId: string | null
}

/**
 * BrowserContext is the top-level management unit.
 * Each context wraps one browser instance (identified by instanceId + cacheDir)
 * and owns a list of sub-page contexts.
 *
 * Structure: contexts[i] = { name, instance: { id, cacheDir }, pages[] }
 *
 * This mirrors the two-level design:
 *   - Main context  → InstanceTabBar row  → BrowserContext
 *   - Sub context   → PageTabBar row      → BrowserPageState
 */
export interface BrowserContext {
  /** Display name (user-editable) */
  name: string
  /** The underlying browser instance */
  instance: {
    id: string
    cacheDir: string
  }
  /** Sub-page contexts owned by this instance */
  pages: BrowserPageState[]
  /** Currently active page id within this context */
  activePageId: string | null
}
