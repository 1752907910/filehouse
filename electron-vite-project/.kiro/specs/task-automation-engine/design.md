# Design Document: Task Automation Engine

## Overview

任务自动化引擎在现有 OOP + 消息驱动架构之上构建，运行于 Electron 主进程（Node.js 环境）。引擎由四个核心部分组成：模块注册表、全局上下文系统、任务执行器、定时调度器。渲染进程通过 IPC 触发执行并接收实时日志推送。

## Architecture

```
Renderer (Vue)                    Main Process (Node.js)
─────────────────                 ──────────────────────────────────────
ScriptEditor.vue  ──invoke──▶  task:runScript  ──▶  TaskRunner
SchedulePanel.vue ──invoke──▶  task:saveSchedule ▶  TaskScheduler
FunctionPanel.vue ◀──send────  task:logEntry       TaskRunner.onLog
                  ◀──send────  task:executionDone

                                  TaskRunner
                                    │ builds GlobalContext
                                    │ injects BrowserInstanceManager
                                    ▼
                                  GlobalContext
                                    │ wraps instances as InstanceHandle
                                    │ wraps pages as PageHandle
                                    ▼
                                  BrowserContext.executeJs / navigate
                                  (existing, unchanged)
```

## Components and Interfaces

### 1. TaskModule 基类

模块分两层：底层 `TaskModule` 接口定义契约，`BaseModule` 抽象基类封装所有常用能力，具体模块继承 `BaseModule` 即可直接使用。

```typescript
// electron/tasks/TaskModule.ts

export interface ModuleParam {
  key: string
  type: 'string' | 'number' | 'boolean' | 'select'
  label: string
  options?: string[]
  default?: unknown
  required?: boolean
}

/** 底层契约接口，供 ModuleRegistry 和 TaskRunner 使用 */
export interface TaskModule {
  id: string
  name: string
  description?: string
  params: ModuleParam[]
  execute(ctx: GlobalContext, params: Record<string, unknown>): Promise<unknown>
}

/**
 * 具体模块继承此基类。
 * 基类在 execute 被调用时自动注入 ctx，
 * 子类通过 this.xxx 直接访问所有能力，无需手动传递 ctx。
 */
export abstract class BaseModule implements TaskModule {
  abstract readonly id: string
  abstract readonly name: string
  readonly description?: string
  readonly params: ModuleParam[] = []

  // 由 TaskRunner 在调用前注入，子类通过 this 访问
  protected ctx!: GlobalContext

  // ── 实例访问快捷方法 ──────────────────────────────────────────────────────
  protected getAllInstances() { return this.ctx.getAllInstances() }
  protected getInstance(id: string) { return this.ctx.getInstance(id) }
  protected randomInstance() { return this.ctx.randomInstance() }
  protected randomInstances(n: number) { return this.ctx.randomInstances(n) }
  protected findInstances(filter: (i: InstanceHandle) => boolean) {
    return this.ctx.findInstances(filter)
  }

  // ── 模块间调用 ────────────────────────────────────────────────────────────
  protected call(moduleId: string, params: Record<string, unknown> = {}) {
    return this.ctx.call(moduleId, params)
  }

  // ── 日志快捷方法 ──────────────────────────────────────────────────────────
  protected log(msg: string, instanceId?: string) {
    this.ctx.log(msg, instanceId, 'info')
  }
  protected warn(msg: string, instanceId?: string) {
    this.ctx.log(msg, instanceId, 'warn')
  }
  protected error(msg: string, instanceId?: string) {
    this.ctx.log(msg, instanceId, 'error')
  }

  // ── Node.js 能力（直接暴露，无需 import）─────────────────────────────────
  protected readonly fs = require('node:fs/promises') as typeof import('node:fs/promises')
  protected readonly path = require('node:path') as typeof import('node:path')

  // ── 工具方法 ──────────────────────────────────────────────────────────────
  /** 等待指定毫秒 */
  protected sleep(ms: number) { return new Promise(r => setTimeout(r, ms)) }

  /** 对所有实例并发执行同一操作，单个失败不影响其他 */
  protected async forAllInstances<T>(
    fn: (inst: InstanceHandle) => Promise<T>
  ): Promise<{ instanceId: string; result?: T; error?: string }[]> {
    const instances = this.getAllInstances()
    const results = await Promise.allSettled(instances.map(fn))
    return results.map((r, i) => ({
      instanceId: instances[i].instanceId,
      result: r.status === 'fulfilled' ? r.value : undefined,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
    }))
  }

  /** 对随机N个实例并发执行 */
  protected async forRandomInstances<T>(
    n: number,
    fn: (inst: InstanceHandle) => Promise<T>
  ): Promise<{ instanceId: string; result?: T; error?: string }[]> {
    const instances = this.randomInstances(n)
    const results = await Promise.allSettled(instances.map(fn))
    return results.map((r, i) => ({
      instanceId: instances[i].instanceId,
      result: r.status === 'fulfilled' ? r.value : undefined,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
    }))
  }

  // ── 子类必须实现 ──────────────────────────────────────────────────────────
  abstract run(params: Record<string, unknown>): Promise<unknown>

  // TaskRunner 调用此方法，注入 ctx 后再调用 run
  async execute(ctx: GlobalContext, params: Record<string, unknown>): Promise<unknown> {
    this.ctx = ctx
    return this.run(params)
  }
}
```

### 1.1 三种模块子类型

#### ActionModule — 有按钮 + 有配置，自动生成到功能区

```typescript
/**
 * 继承此类的模块会自动在功能区生成一个可点击按钮。
 * 按钮点击后弹出配置表单（由 params 自动渲染），确认后执行。
 */
export abstract class ActionModule extends BaseModule {
  readonly moduleType = 'action' as const

  /** 按钮显示文字，默认使用 name */
  readonly buttonLabel?: string

  /** 按钮图标（emoji 或 icon key） */
  readonly buttonIcon?: string

  /** 按钮分组，同组按钮在功能区归类显示 */
  readonly group?: string
}
```

#### ServiceModule — 无按钮，后台长线运行

```typescript
/**
 * 继承此类的模块在后台持续运行，不在功能区显示按钮。
 * 适合：监听页面变化、定时轮询、保持登录状态等长线任务。
 * start/stop 由 TaskScheduler 或用户在设置面板控制。
 */
export abstract class ServiceModule extends BaseModule {
  readonly moduleType = 'service' as const

  private _running = false
  get isRunning() { return this._running }

  /** 启动服务，内部可用 while(this.isRunning) 循环 */
  abstract start(params: Record<string, unknown>): Promise<void>

  /** 停止服务 */
  stop(): void { this._running = false }

  // run() 代理到 start()
  async run(params: Record<string, unknown>): Promise<unknown> {
    this._running = true
    try { await this.start(params) }
    finally { this._running = false }
    return null
  }
}
```

#### ConfigModule — 有配置，无按钮，纯数据

```typescript
/**
 * 继承此类的模块只提供配置数据，不触发执行。
 * 适合：全局参数配置、账号信息、目标URL列表等。
 * 其他模块通过 ctx.call('configModuleId', {}) 读取配置值。
 */
export abstract class ConfigModule extends BaseModule {
  readonly moduleType = 'config' as const

  // run() 直接返回当前配置值
  async run(params: Record<string, unknown>): Promise<unknown> {
    return params
  }
}
```

### 1.2 Param 类型完整预制方案

```typescript
export type ModuleParam =
  | { key: string; label: string; type: 'string';   default?: string;   required?: boolean; placeholder?: string }
  | { key: string; label: string; type: 'number';   default?: number;   required?: boolean; min?: number; max?: number }
  | { key: string; label: string; type: 'boolean';  default?: boolean }
  | { key: string; label: string; type: 'select';   default?: string;   options: { label: string; value: string }[] }
  | { key: string; label: string; type: 'multiselect'; default?: string[]; options: { label: string; value: string }[] }
  | { key: string; label: string; type: 'filepath'; default?: string;   filters?: { name: string; extensions: string[] }[] }
  | { key: string; label: string; type: 'dirpath';  default?: string }
  | { key: string; label: string; type: 'textarea'; default?: string;   rows?: number }
  | { key: string; label: string; type: 'list';     default?: string[]; placeholder?: string }  // 多行文本列表
  | { key: string; label: string; type: 'json';     default?: unknown }                          // JSON 编辑器
```

`ConfigFieldRenderer.vue` 根据 `type` 自动渲染对应的输入控件，filepath/dirpath 类型自动调用 Electron dialog。

**具体模块写法示例**：

```typescript
// ActionModule 示例 — 有按钮，点击后弹配置表单执行
export class ExportDataModule extends ActionModule {
  readonly id = 'exportData'
  readonly name = '导出店铺数据'
  readonly buttonLabel = '📦 导出数据'
  readonly group = '数据操作'
  readonly params = [
    { key: 'outputDir', type: 'dirpath' as const, label: '输出目录', default: './export' },
    { key: 'format', type: 'select' as const, label: '格式', options: [
      { label: 'JSON', value: 'json' },
      { label: 'CSV', value: 'csv' },
    ]},
  ]

  async run(params: { outputDir: string; format: string }) {
    await this.forAllInstances(async (inst) => {
      const page = inst.getActivePage()
      const data = await page.request({ method: 'GET', url: '/api/shop/data' })
      const file = this.path.join(params.outputDir, `${inst.instanceId}.${params.format}`)
      await this.fs.writeFile(file, JSON.stringify(data.body, null, 2))
      this.log(`导出完成 → ${file}`, inst.instanceId)
    })
  }
}

// ServiceModule 示例 — 后台保持登录状态
export class KeepAliveService extends ServiceModule {
  readonly id = 'keepAlive'
  readonly name = '保持登录'
  readonly params = [
    { key: 'intervalSec', type: 'number' as const, label: '心跳间隔(秒)', default: 60 }
  ]

  async start(params: { intervalSec: number }) {
    while (this.isRunning) {
      await this.forAllInstances(async (inst) => {
        await inst.getActivePage().request({ method: 'GET', url: '/api/ping' })
      })
      await this.sleep(params.intervalSec * 1000)
    }
  }
}

// ConfigModule 示例 — 全局账号配置
export class AccountConfigModule extends ConfigModule {
  readonly id = 'accountConfig'
  readonly name = '账号配置'
  readonly params = [
    { key: 'targetUrl', type: 'string' as const, label: '目标地址', default: 'http://fxg.jinritemai.com' },
    { key: 'accounts', type: 'list' as const, label: '账号列表', placeholder: '每行一个账号' },
  ]
}
```

### 2. ModuleRegistry

```typescript
// electron/tasks/ModuleRegistry.ts
export class ModuleRegistry {
  private modules = new Map<string, TaskModule>()

  register(module: TaskModule): void
  unregister(id: string): void
  get(id: string): TaskModule | undefined
  getAll(): TaskModule[]
  has(id: string): boolean
}
```

### 3. GlobalContext

```typescript
// electron/tasks/GlobalContext.ts
export class GlobalContext {
  readonly executionId: string
  prevResult: unknown = undefined

  constructor(
    private manager: BrowserInstanceManager,
    private registry: ModuleRegistry,
    private logFn: (entry: LogEntry) => void,
    executionId: string
  )

  // 实例访问
  getAllInstances(): InstanceHandle[]
  getInstance(instanceId: string): InstanceHandle
  randomInstance(): InstanceHandle
  randomInstances(n: number): InstanceHandle[]
  findInstances(filter: (inst: InstanceHandle) => boolean): InstanceHandle[]

  // 模块间调用
  async call(moduleId: string, params: Record<string, unknown>): Promise<unknown>

  // 日志
  log(message: string, instanceId?: string, level?: 'info' | 'warn' | 'error'): void
}
```

### 4. InstanceHandle

```typescript
// electron/tasks/InstanceHandle.ts
export class InstanceHandle {
  readonly instanceId: string
  readonly name: string
  private tags = new Set<string>()

  constructor(private ctx: BrowserContext, private manager: BrowserInstanceManager)

  // 页面访问
  getAllPages(): PageHandle[]
  getActivePage(): PageHandle
  randomPage(): PageHandle
  findPage(filter: (page: PageHandle) => boolean): PageHandle | null

  // 标签系统
  addTag(tag: string): void
  removeTag(tag: string): void
  hasTag(tag: string): boolean
  getTags(): string[]
}
```

### 5. PageHandle

PageHandle 采用**双轨制**：UI 展示用 Electron webview，自动化控制用 Playwright 通过 CDP 连接同一实例。

```typescript
// electron/tasks/PageHandle.ts
export class PageHandle {
  readonly pageId: string
  readonly url: string
  readonly title: string

  // Playwright Page 对象，通过 CDP 连接到对应 webview
  private _pwPage: import('playwright-core').Page | null = null

  constructor(
    private instanceId: string,
    private pageId: string,
    private manager: BrowserInstanceManager
  )

  // 获取或懒初始化 Playwright Page（通过 CDP）
  private async getPage(): Promise<import('playwright-core').Page>

  // ── 导航 ──────────────────────────────────────────────────────────────────
  async navigate(url: string): Promise<void>

  // ── DOM 操作（Playwright 实现，支持自动等待）──────────────────────────────
  async waitFor(selector: string, timeout?: number): Promise<void>
  async click(selector: string): Promise<void>
  async fill(selector: string, value: string): Promise<void>
  async getText(selector: string): Promise<string>
  async getAttr(selector: string, attr: string): Promise<string>
  async exists(selector: string): Promise<boolean>

  // ── JS 执行 ───────────────────────────────────────────────────────────────
  async eval<T = unknown>(code: string): Promise<T>

  // ── 截图 ──────────────────────────────────────────────────────────────────
  async screenshot(): Promise<string>  // base64 PNG

  // ── HTTP 接口请求（Playwright APIRequestContext，携带浏览器 cookie）────────
  async request(options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
    url: string
    headers?: Record<string, string>
    body?: unknown        // JSON 自动序列化
    form?: Record<string, string>
  }): Promise<{ status: number; headers: Record<string, string>; body: unknown }>
}
```

**CDP 连接方式**：每个 BrowserContext 对应一个 `persist:{instanceId}` partition，Electron 启动时为每个 partition 开启独立的远程调试端口，Playwright 通过 `chromium.connectOverCDP()` 连接。

```typescript
// 连接示例
const browser = await chromium.connectOverCDP(`http://localhost:${debugPort}`)
const context = browser.contexts()[0]
const page = context.pages().find(p => p.url() === targetUrl)
```

### 6. Script 数据结构

```typescript
// electron/tasks/Script.ts
export type StepTarget =
  | { type: 'global' }
  | { type: 'all' }
  | { type: 'single'; instanceId: string }
  | { type: 'random'; count: number }
  | { type: 'filter'; tag: string }

export interface ScriptStep {
  id: string
  moduleId: string
  params: Record<string, unknown>
  target?: StepTarget          // default: global
  continueOnError?: boolean    // default: false
  label?: string               // 显示名称
}

export interface Script {
  id: string
  name: string
  description?: string
  steps: ScriptStep[]
  createdAt: number
  updatedAt: number
}
```

### 7. TaskRunner

```typescript
// electron/tasks/TaskRunner.ts
export interface ExecutionResult {
  executionId: string
  scriptId: string
  startTime: number
  endTime: number
  success: boolean
  stepResults: StepResult[]
}

export interface StepResult {
  stepId: string
  moduleId: string
  success: boolean
  result?: unknown
  error?: string
  instanceResults?: { instanceId: string; success: boolean; result?: unknown; error?: string }[]
}

export class TaskRunner {
  onLog: ((entry: LogEntry) => void) | null = null
  onDone: ((result: ExecutionResult) => void) | null = null

  constructor(
    private manager: BrowserInstanceManager,
    private registry: ModuleRegistry
  )

  async run(script: Script): Promise<ExecutionResult>
  isRunning(scriptId: string): boolean
}
```

### 8. TaskScheduler

```typescript
// electron/tasks/TaskScheduler.ts
export interface ScheduleConfig {
  id: string
  scriptId: string
  name: string
  intervalMs?: number      // 间隔触发（毫秒）
  cron?: string            // cron 表达式（可选，需安装 node-cron）
  enabled: boolean
  lastRunAt?: number
  nextRunAt?: number
}

export class TaskScheduler {
  constructor(
    private runner: TaskRunner,
    private scriptStore: ScriptStore,
    private appRoot: string
  )

  addSchedule(config: ScheduleConfig): void
  removeSchedule(id: string): void
  enableSchedule(id: string): void
  disableSchedule(id: string): void
  getAll(): ScheduleConfig[]
  start(): void   // 启动所有已启用的调度
  stop(): void    // 停止所有调度
}
```

### 9. ScriptStore（持久化）

```typescript
// electron/tasks/ScriptStore.ts
export class ScriptStore {
  constructor(private appRoot: string)

  saveScript(script: Script): void
  loadScript(id: string): Script | null
  loadAll(): Script[]
  deleteScript(id: string): void
  saveSchedules(configs: ScheduleConfig[]): void
  loadSchedules(): ScheduleConfig[]
}
// 存储路径：{appRoot}/tasks/scripts.json, {appRoot}/tasks/schedules.json
```

## Data Models

### LogEntry

```typescript
export interface LogEntry {
  id: string
  executionId: string
  time: number
  level: 'info' | 'warn' | 'error'
  message: string
  instanceId?: string
  stepId?: string
}
```

### PageHandle DOM 操作实现原理

所有 DOM 操作通过 `wc.executeJavaScript()` 注入 JS 实现，无需 Playwright：

```typescript
// waitFor 实现
async waitFor(selector: string, timeout = 10000): Promise<void> {
  const code = `
    new Promise((resolve, reject) => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (el) { resolve(); return }
      const obs = new MutationObserver(() => {
        if (document.querySelector(${JSON.stringify(selector)})) {
          obs.disconnect(); resolve()
        }
      })
      obs.observe(document.body, { childList: true, subtree: true })
      setTimeout(() => { obs.disconnect(); reject(new Error('waitFor timeout: ${selector}')) }, ${timeout})
    })
  `
  await this.eval(code)
}

// click 实现
async click(selector: string): Promise<void> {
  await this.eval(`document.querySelector(${JSON.stringify(selector)})?.click()`)
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do.*

Property 1: 模块注册唯一性
*For any* 模块ID，ModuleRegistry 中最多存在一个该ID的模块，后注册的覆盖先注册的
**Validates: Requirements 1.1, 1.2**

Property 2: GlobalContext 实例完整性
*For any* GlobalContext，getAllInstances() 返回的列表长度等于 BrowserInstanceManager 中的实例数量
**Validates: Requirements 2.1**

Property 3: randomInstances 不重复性
*For any* n ≤ 实例总数，randomInstances(n) 返回的列表中不存在重复的 instanceId
**Validates: Requirements 2.4**

Property 4: 并发执行结果完整性
*For any* 包含 N 个目标实例的步骤，执行完成后 instanceResults 数组长度等于 N
**Validates: Requirements 4.1, 4.3**

Property 5: 脚本持久化往返一致性
*For any* 合法的 Script 对象，保存后再加载应得到结构等价的对象
**Validates: Requirements 3.7**

Property 6: 调度配置持久化往返一致性
*For any* 合法的 ScheduleConfig 对象，保存后再加载应得到结构等价的对象
**Validates: Requirements 5.6**

Property 7: continueOnError 隔离性
*For any* 步骤失败且 continueOnError=true 的脚本，后续步骤仍应被执行
**Validates: Requirements 3.5**

Property 8: 执行日志 executionId 一致性
*For any* 单次脚本执行产生的所有 LogEntry，其 executionId 字段值相同
**Validates: Requirements 6.1, 6.3**

## Error Handling

| 场景 | 处理方式 |
|------|---------|
| 模块不存在 | 抛出 `ModuleNotFoundError: module '${id}' not registered` |
| 实例不存在 | 抛出 `InstanceNotFoundError: instance '${id}' not found` |
| 页面无 WebContents | 抛出 `PageNotReadyError: page '${id}' has no webContents` |
| waitFor 超时 | 抛出 `TimeoutError: waitFor('${selector}') timed out after ${ms}ms` |
| 单实例执行失败 | 记录到 instanceResults，不影响其他实例 |
| 步骤失败且 continueOnError=false | 终止脚本，记录 ExecutionResult.success=false |
| 调度触发时上次未完成 | 跳过本次，记录 warn 日志 |

## Testing Strategy

**单元测试**（vitest）：
- ModuleRegistry 的注册/覆盖/注销逻辑
- GlobalContext 的 randomInstances 不重复性
- ScriptStore 的序列化/反序列化往返
- TaskScheduler 的启用/禁用状态管理

**属性测试**（fast-check）：
- Property 3: 生成随机实例列表和随机 n，验证 randomInstances 不重复
- Property 5/6: 生成随机 Script/ScheduleConfig，验证持久化往返等价
- Property 7: 生成随机步骤序列（含失败步骤），验证 continueOnError 行为
- Property 8: 生成随机执行序列，验证所有日志 executionId 一致

每个属性测试最少运行 100 次迭代。测试注释格式：
`// Feature: task-automation-engine, Property N: <property_text>`
