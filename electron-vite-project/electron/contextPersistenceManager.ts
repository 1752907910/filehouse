import { PersistentFileManager } from './persistentFileManager'
import type { ContextSnapshot } from './BrowserContext'

export interface PersistedContexts {
  activeInstanceId: string | null
  instances: ContextSnapshot[]
}

export class ContextPersistenceManager extends PersistentFileManager<PersistedContexts> {
  constructor(appRoot: string) {
    super(appRoot, 'contexts')
  }

  load(): PersistedContexts | null {
    return this.ref.value
  }

  save(data: PersistedContexts): void {
    this.ref.value = data
  }
}
