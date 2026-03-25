export class ModuleNotFoundError extends Error {
  constructor(moduleId: string) {
    super(`Module '${moduleId}' not registered`)
    this.name = 'ModuleNotFoundError'
  }
}

export class InstanceNotFoundError extends Error {
  constructor(instanceId: string) {
    super(`Instance '${instanceId}' not found`)
    this.name = 'InstanceNotFoundError'
  }
}

export class PageNotReadyError extends Error {
  constructor(pageId: string) {
    super(`Page '${pageId}' has no webContents registered`)
    this.name = 'PageNotReadyError'
  }
}

export class TimeoutError extends Error {
  constructor(selector: string, ms: number) {
    super(`waitFor('${selector}') timed out after ${ms}ms`)
    this.name = 'TimeoutError'
  }
}
