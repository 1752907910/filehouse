// ── Param Types ───────────────────────────────────────────────────────────────

export type ModuleParam =
  | { key: string; label: string; type: 'string';      default?: string;   required?: boolean; placeholder?: string }
  | { key: string; label: string; type: 'number';      default?: number;   required?: boolean; min?: number; max?: number }
  | { key: string; label: string; type: 'boolean';     default?: boolean }
  | { key: string; label: string; type: 'select';      default?: string;   required?: boolean; options: { label: string; value: string }[] }
  | { key: string; label: string; type: 'multiselect'; default?: string[]; options: { label: string; value: string }[] }
  | { key: string; label: string; type: 'filepath';    default?: string;   filters?: { name: string; extensions: string[] }[] }
  | { key: string; label: string; type: 'dirpath';     default?: string }
  | { key: string; label: string; type: 'textarea';    default?: string;   rows?: number }
  | { key: string; label: string; type: 'list';        default?: string[]; placeholder?: string }
  | { key: string; label: string; type: 'filelist';    default?: string[]; filters?: { name: string; extensions: string[] }[] }
  | { key: string; label: string; type: 'json';        default?: unknown }

// ── Module Interface ──────────────────────────────────────────────────────────

// ── Module Interface ──────────────────────────────────────────────────────────

/**
 * IExecutionScope — 模块执行期间可访问的最小接口。
 * ExecutionScope 实现此接口，避免 types.ts 与 GlobalContext.ts 循环引用。
 */
export interface IExecutionScope {
  readonly executionId: string
  prevResult: unknown
  getAllInstances(): import('./InstanceHandle').InstanceHandle[]
  getInstance(instanceId: string): import('./InstanceHandle').InstanceHandle
  randomInstance(): import('./InstanceHandle').InstanceHandle
  randomInstances(n: number): import('./InstanceHandle').InstanceHandle[]
  findInstances(filter: (inst: import('./InstanceHandle').InstanceHandle) => boolean): import('./InstanceHandle').InstanceHandle[]
  call(moduleId: string): Promise<unknown>
  getModuleConfig(moduleId: string): Record<string, unknown>
  getStore<T>(key: string, defaults: () => T): import('./InstanceStore').InstanceStore<T>
  isStopped(): boolean
  log(message: string, instanceId?: string, level?: LogEntry['level']): void
}

export interface TaskModule {
  id: string
  name: string
  description?: string
  params: ModuleParam[]
  moduleType: 'action' | 'service' | 'config'
  /** ActionModule 专有：按钮显示文字 */
  buttonLabel?: string
  /** ActionModule 专有：按钮图标 */
  buttonIcon?: string
  /** ActionModule 专有：功能分组 */
  group?: string
  /** ActionModule 专有：编排链子模块 ID 列表 */
  calls?: string[]
  execute(ctx: IExecutionScope, params: Record<string, unknown>): Promise<unknown>
}

// ── Script ────────────────────────────────────────────────────────────────────

export type StepTarget =
  | { type: 'global' }
  | { type: 'all' }
  | { type: 'sequential' }
  | { type: 'single'; instanceId: string }
  | { type: 'random'; count: number }
  | { type: 'filter'; tag: string }

export interface ScriptStep {
  id: string
  moduleId: string
  params: Record<string, unknown>
  target?: StepTarget
  continueOnError?: boolean
  label?: string
}

export interface Script {
  id: string
  name: string
  description?: string
  steps: ScriptStep[]
  createdAt: number
  updatedAt: number
}

// ── Schedule ──────────────────────────────────────────────────────────────────

export interface ScheduleConfig {
  id: string
  scriptId: string
  name: string
  intervalMs?: number
  cron?: string
  enabled: boolean
  lastRunAt?: number
  nextRunAt?: number
}

// ── Execution ─────────────────────────────────────────────────────────────────

export interface LogEntry {
  id: string
  executionId: string
  time: number
  level: 'info' | 'warn' | 'error'
  message: string
  instanceId?: string
  stepId?: string
}

export interface InstanceStepResult {
  instanceId: string
  success: boolean
  result?: unknown
  error?: string
}

export interface StepResult {
  stepId: string
  moduleId: string
  success: boolean
  result?: unknown
  error?: string
  instanceResults?: InstanceStepResult[]
}

export interface ExecutionResult {
  executionId: string
  scriptId: string
  startTime: number
  endTime: number
  success: boolean
  stepResults: StepResult[]
}

// ── Request ───────────────────────────────────────────────────────────────────

export interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  url: string
  headers?: Record<string, string>
  body?: unknown
  form?: Record<string, string>
}

export interface RequestResult {
  status: number
  headers: Record<string, string>
  body: unknown
}
