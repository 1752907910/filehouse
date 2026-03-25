export const IPC = {
  // Instance commands
  BROWSER_CREATE_INSTANCE: 'browser:createInstance',
  BROWSER_CLOSE_INSTANCE: 'browser:closeInstance',
  BROWSER_RENAME_INSTANCE: 'browser:renameInstance',
  BROWSER_SET_ACTIVE_INSTANCE: 'browser:setActiveInstance',
  // Page commands
  BROWSER_CREATE_PAGE: 'browser:createPage',
  BROWSER_CLOSE_PAGE: 'browser:closePage',
  BROWSER_SET_ACTIVE_PAGE: 'browser:setActivePage',
  // Navigation / execution
  BROWSER_NAVIGATE: 'browser:navigate',
  BROWSER_REGISTER_WEBCONTENTS: 'browser:registerWebContents',
  BROWSER_EXECUTE_JS: 'browser:executeJs',
  // Webview event relay (send, not invoke)
  BROWSER_UPDATE_PAGE_STATE: 'browser:updatePageState',
  // Context state push from main → renderer
  CONTEXT_STATE_CHANGED: 'context:stateChanged',
  CONTEXT_LOAD: 'context:load',
  // Debug
  DEBUG_OPEN_WINDOW: 'debug:openWindow',
  DEBUG_CONSOLE_LOG: 'debug:consoleLog',
  DEBUG_OPEN_DEVTOOLS: 'debug:openDevTools',
  DEBUG_OPEN_MAIN_DEVTOOLS: 'debug:openMainDevTools',
  DEBUG_GET_SNAPSHOT: 'debug:getSnapshot',
  // Config / dialog
  CONFIG_LOAD: 'config:load',
  CONFIG_SAVE: 'config:save',
  DIALOG_OPEN_FILE: 'dialog:openFile',
  DIALOG_OPEN_FILES: 'dialog:openFiles',
  // Task engine
  TASK_RUN_SCRIPT: 'task:runScript',
  TASK_STOP_SCRIPT: 'task:stopScript',
  TASK_STOP_ALL: 'task:stopAll',
  TASK_GET_SCRIPTS: 'task:getScripts',
  TASK_SAVE_SCRIPT: 'task:saveScript',
  TASK_DELETE_SCRIPT: 'task:deleteScript',
  TASK_GET_MODULES: 'task:getModules',
  TASK_GET_SCHEDULES: 'task:getSchedules',
  TASK_SAVE_SCHEDULE: 'task:saveSchedule',
  TASK_REMOVE_SCHEDULE: 'task:removeSchedule',
  TASK_TOGGLE_SCHEDULE: 'task:toggleSchedule',
  // Task engine push events (main → renderer)
  TASK_LOG_ENTRY: 'task:logEntry',
  TASK_LOG_BATCH: 'task:logBatch',
  TASK_EXECUTION_DONE: 'task:executionDone',
  // WebContents 活动管理
  BROWSER_RESUME_ALL: 'browser:resumeAll',
  BROWSER_SUSPEND_ALL: 'browser:suspendAll',
} as const

export interface CreateInstanceResult {
  instanceId: string
  name: string
  cacheDir: string
  pageId: string
}

export type ConfigData = Record<string, Record<string, unknown>>

export interface ModuleDescriptor {
  id: string
  name: string
  description?: string
  params: unknown[]
  moduleType: 'action' | 'service' | 'config'
  buttonLabel?: string
  buttonIcon?: string
  group?: string
  calls?: string[]
}
