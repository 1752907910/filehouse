# Design Document: Browser Automation Layout

## Overview

本设计描述浏览器自动化桌面应用的 UI 布局系统、模块化扩展框架、多浏览器实例管理和配置持久化方案。

技术栈：Electron 30 + Vue 3 + TypeScript + Playwright Core

核心设计原则：
- **声明式注册**：通过类继承声明功能/配置，注册后自动渲染，无需修改 UI 组件
- **实例隔离**：每个 BrowserInstance 拥有独立的 Playwright 持久化上下文和缓存目录
- **进程分离**：Playwright 浏览器控制在 Main Process，WebView 渲染在 Renderer Process，通过 IPC 通信

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Renderer Process (Vue 3)                  │
│                                                             │
│  ┌──────────┐  ┌──────────────────────────────────────────┐ │
│  │ Sidebar  │  │              ViewerArea                  │ │
│  │          │  │  ┌────────────────────────────────────┐  │ │
│  │ TabCtrl  │  │  │        InstanceTabBar              │  │ │
│  │ ┌──────┐ │  │  ├────────────────────────────────────┤  │ │
│  │ │Func  │ │  │  │         PageTabBar                 │  │ │
│  │ │Panel │ │  │  ├────────────────────────────────────┤  │ │
│  │ ├──────┤ │  │  │   <webview> (per BrowserPage)      │  │ │
│  │ │Conf  │ │  │  └────────────────────────────────────┘  │ │
│  │ │Panel │ │  └──────────────────────────────────────────┘ │
│  │ └──────┘ │                                               │
│  └──────────┘                                               │
│                                                             │
│  ModuleRegistry  BrowserInstanceStore  ConfigStore          │
└─────────────────────────────────────────────────────────────┘
         │ IPC (ipcRenderer.invoke)
┌─────────────────────────────────────────────────────────────┐
│                     Main Process                            │
│                                                             │
│  BrowserInstanceManager                                     │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  Instance 1: launchPersistentContext(cache/ctx1)    │   │
│  │  Instance 2: launchPersistentContext(cache/ctx2)    │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ConfigFileManager (读写 config.json)                       │
└─────────────────────────────────────────────────────────────┘
```

## Components and Interfaces

### 1. ModuleRegistry（Renderer）

全局单例，管理所有已注册的 ActionModule 和 ConfigModule。

```typescript
class ModuleRegistry {
  private actionModules: ActionModule[] = []
  private configModules: ConfigModule[] = []

  registerAction(module: ActionModule): void
  registerConfig(module: ConfigModule): void
  getActionModules(): ActionModule[]
  getConfigModules(): ConfigModule[]
}

export const registry = new ModuleRegistry()
```

### 2. ActionModule 基类（Renderer）

```typescript
interface ActionItem {
  label: string
  handler: (instanceId: string) => void
  disabled?: boolean
}

abstract class ActionModule {
  abstract name: string
  abstract actions: ActionItem[]
}

// 内置实现
class NavigationModule extends ActionModule {
  name = '页面导航'
  actions = [{
    label: '导航到登录页',
    handler: (instanceId: string) => {
      // 通过 BrowserInstanceStore 触发导航
    }
  }]
}
```

### 3. ConfigModule 基类与 ConfigField 类型（Renderer）

```typescript
type FieldType = 'text' | 'file' | 'multiline' | 'checkbox' | 'select' | 'multiselect' | 'toggle' | 'list'

abstract class ConfigField<T = unknown> {
  abstract id: string
  abstract label: string
  abstract type: FieldType
  abstract defaultValue: T
  value: T  // 运行时值，由 ConfigStore 管理
}

class TextInputField extends ConfigField<string> { type = 'text' as const }
class FileSelectorField extends ConfigField<string> { type = 'file' as const }
class MultilineTextField extends ConfigField<string> { type = 'multiline' as const }
class CheckboxField extends ConfigField<boolean> { type = 'checkbox' as const }
class SelectField extends ConfigField<string> {
  type = 'select' as const
  options: { label: string; value: string }[]
}
class MultiSelectField extends ConfigField<string[]> {
  type = 'multiselect' as const
  options: { label: string; value: string }[]
}
class BoolToggleField extends ConfigField<boolean> { type = 'toggle' as const }
class ListField extends ConfigField<string[]> { type = 'list' as const }

abstract class ConfigModule {
  abstract id: string
  abstract name: string
  abstract fields: ConfigField[]
}

// 内置实现
class GeneralConfigModule extends ConfigModule {
  id = 'generalConfig'
  name = '通用配置'
  fields = [
    new TextInputField({ id: 'targetUrl', label: '目标 URL', defaultValue: 'http://fxg.jinritemai.com/login/common' })
  ]
}
```

### 4. BrowserInstanceStore（Renderer - Pinia Store）

Renderer 侧的实例状态管理，通过 IPC 与 Main Process 的 BrowserInstanceManager 通信。

```typescript
interface BrowserPageState {
  id: string
  title: string
  url: string
  isLoading: boolean
  hasError: boolean
}

interface BrowserInstanceState {
  id: string
  name: string
  cacheDir: string  // e.g. "cache/ctx1"
  pages: BrowserPageState[]
  activePageId: string | null
}

// Pinia Store
const useBrowserInstanceStore = defineStore('browserInstance', {
  state: () => ({
    instances: [] as BrowserInstanceState[],
    activeInstanceId: null as string | null,
  }),
  actions: {
    async createInstance(): Promise<string>
    async closeInstance(instanceId: string): Promise<void>
    async createPage(instanceId: string): Promise<string>
    async closePage(instanceId: string, pageId: string): Promise<void>
    async navigate(instanceId: string, pageId: string, url: string): Promise<void>
    setActiveInstance(instanceId: string): void
    setActivePage(instanceId: string, pageId: string): void
  }
})
```

### 5. BrowserInstanceManager（Main Process）

Main Process 侧，管理 Playwright 浏览器上下文生命周期。

```typescript
// electron/browserInstanceManager.ts
import { chromium, BrowserContext, Page } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'

interface ManagedInstance {
  id: string
  context: BrowserContext
  pages: Map<string, Page>
  cacheDir: string
}

class BrowserInstanceManager {
  private instances = new Map<string, ManagedInstance>()
  private instanceCounter = 0

  async createInstance(): Promise<{ instanceId: string; cacheDir: string }>
  async closeInstance(instanceId: string): Promise<void>
  async createPage(instanceId: string): Promise<string>
  async closePage(instanceId: string, pageId: string): Promise<void>
  async navigate(instanceId: string, pageId: string, url: string): Promise<void>
  getInstanceCacheDir(index: number): string  // returns "cache/ctx{N}"
}
```

### 6. IPC Channels

Main Process 注册以下 IPC handler，Renderer 通过 `ipcRenderer.invoke` 调用：

| Channel | 参数 | 返回值 | 说明 |
|---|---|---|---|
| `browser:createInstance` | - | `{ instanceId, cacheDir }` | 创建新浏览器实例 |
| `browser:closeInstance` | `instanceId` | `void` | 关闭并销毁实例 |
| `browser:createPage` | `instanceId` | `pageId` | 在实例内创建新页面 |
| `browser:closePage` | `instanceId, pageId` | `void` | 关闭页面 |
| `browser:navigate` | `instanceId, pageId, url` | `void` | 导航到指定 URL |
| `config:load` | - | `ConfigData` | 读取 config.json |
| `config:save` | `ConfigData` | `void` | 写入 config.json |
| `dialog:openFile` | `options` | `string \| null` | 打开文件选择对话框 |

### 7. ConfigStore（Renderer - Pinia Store）

```typescript
const useConfigStore = defineStore('config', {
  state: () => ({
    data: {} as Record<string, Record<string, unknown>>
  }),
  actions: {
    async load(): Promise<void>  // 从 Main Process 读取 config.json
    async save(): Promise<void>  // 写入 config.json
    getValue(moduleId: string, fieldId: string): unknown
    setValue(moduleId: string, fieldId: string, value: unknown): void  // 自动触发 save
  }
})
```

### 8. Vue 组件树

```
App.vue
├── Sidebar.vue
│   ├── TabControl.vue
│   ├── FunctionPanel.vue
│   │   └── ActionModuleGroup.vue (v-for modules)
│   └── ConfigPanel.vue
│       ├── ConfigModuleGroup.vue (v-for modules)
│       └── ConfigFieldRenderer.vue (动态渲染字段类型)
└── ViewerArea.vue
    ├── InstanceTabBar.vue
    ├── PageTabBar.vue
    └── WebViewContainer.vue
        └── <webview> (v-for pages, v-show active)
```

## Data Models

### BrowserInstance 状态数据流

```
用户点击"新建实例"
  → BrowserInstanceStore.createInstance()
  → ipcRenderer.invoke('browser:createInstance')
  → Main: BrowserInstanceManager.createInstance()
      → 分配 cacheDir = "cache/ctx{N}"
      → fs.mkdirSync(cacheDir, { recursive: true })
      → chromium.launchPersistentContext(cacheDir, { headless: false })
      → 自动创建第一个 Page
  → 返回 { instanceId, cacheDir }
  → Store 更新 instances 列表
  → InstanceTabBar 自动渲染新标签
```

### 配置数据结构（config.json）

```json
{
  "generalConfig": {
    "targetUrl": "http://fxg.jinritemai.com/login/common"
  },
  "myCustomModule": {
    "username": "user@example.com",
    "retryCount": 3
  }
}
```

### 缓存目录结构

```
项目根目录/
├── cache/
│   ├── ctx1/    ← 实例1的 Playwright 持久化上下文
│   ├── ctx2/    ← 实例2的持久化上下文
│   └── ctx3/
├── config.json  ← 配置持久化文件
└── ...
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*


Property 1: 模块注册后可被检索
*For any* ActionModule 或 ConfigModule 实例，注册到 ModuleRegistry 后，调用对应的 `getActionModules()` 或 `getConfigModules()` 应包含该模块
**Validates: Requirements 3.3, 4.1**

Property 2: 模块注册顺序保持不变
*For any* 按顺序注册的 ActionModule 列表，`getActionModules()` 返回的顺序应与注册顺序完全一致
**Validates: Requirements 3.4**

Property 3: 配置数据 round-trip
*For any* 合法的配置数据对象，将其保存到 config.json 后再读取，应得到与原始数据等价的对象
**Validates: Requirements 6.1, 6.3**

Property 4: 配置 JSON 结构为嵌套格式
*For any* 包含多个 ConfigModule 的配置，序列化后的 JSON 应以模块 ID 为顶层键、字段 ID 为子键
**Validates: Requirements 6.5**

Property 5: 缺失配置使用默认值
*For any* ConfigField，当 config.json 中不存在对应键时，读取到的值应等于该字段声明的 defaultValue
**Validates: Requirements 6.4 (edge-case)**

Property 6: 浏览器实例缓存目录唯一性
*For any* N 个已创建的 BrowserInstance，所有实例的 cacheDir 路径应互不相同
**Validates: Requirements 6b.1**

Property 7: 销毁实例后缓存目录保留
*For any* 已创建并随后被销毁的 BrowserInstance，其对应的 cacheDir 目录应在销毁后仍然存在于文件系统中
**Validates: Requirements 6b.4**

Property 8: 实例生命周期一致性
*For any* 创建后再销毁的 BrowserInstance，销毁后 BrowserInstanceManager 的实例列表中不应再包含该实例
**Validates: Requirements 7.1, 7.2**

Property 9: ActionItem handler 接收正确的 instanceId
*For any* 激活的 BrowserInstance 和注册的 ActionModule，点击其中任意按钮时，handler 接收到的 instanceId 应等于当前激活实例的 id
**Validates: Requirements 8.2**

Property 10: 无激活实例时按钮禁用
*For any* ActionModule，当 activeInstanceId 为 null 时，该模块所有 ActionItem 的 disabled 状态应为 true
**Validates: Requirements 8.3**

## Error Handling

| 场景 | 处理方式 |
|---|---|
| config.json 不存在 | 使用所有字段的 defaultValue，不报错 |
| config.json JSON 解析失败 | 使用默认值，在控制台输出警告 |
| Playwright 启动失败 | 在 ViewerArea 显示错误信息，不崩溃应用 |
| WebView 页面加载失败 | 显示错误提示，提供重试按钮 |
| 缓存目录创建失败 | 抛出错误，阻止实例创建，提示用户检查权限 |
| IPC 调用超时 | 返回错误状态，UI 显示操作失败提示 |

## Testing Strategy

### 单元测试（Vitest）

针对纯逻辑层：
- `ModuleRegistry`：注册、检索、顺序
- `ConfigStore`：序列化/反序列化、默认值回退
- `BrowserInstanceManager`：实例创建/销毁、缓存目录分配
- 各 `ConfigField` 子类：type 字段、defaultValue

### 属性测试（fast-check + Vitest）

使用 [fast-check](https://github.com/dubzzz/fast-check) 库，每个属性测试运行最少 100 次。

每个属性测试注释格式：
```typescript
// Feature: browser-automation-layout, Property N: <property_text>
```

| 属性 | 测试策略 |
|---|---|
| Property 1 | 生成随机模块名和按钮列表，注册后验证 registry 包含 |
| Property 2 | 生成随机顺序的模块列表，注册后验证顺序一致 |
| Property 3 | 生成随机配置对象，save → load，验证等价 |
| Property 4 | 生成随机多模块配置，验证 JSON 结构 |
| Property 5 | 生成随机字段和默认值，config.json 为空时验证默认值 |
| Property 6 | 生成 N 个实例，验证 cacheDir 集合无重复 |
| Property 7 | 创建实例后销毁，验证目录存在 |
| Property 8 | 创建后销毁，验证 instances 不包含该 id |
| Property 9 | 生成随机实例 id，激活后点击按钮，验证 handler 参数 |
| Property 10 | activeInstanceId = null 时，验证所有按钮 disabled |
