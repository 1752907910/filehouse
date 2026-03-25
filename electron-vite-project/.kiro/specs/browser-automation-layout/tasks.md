# Implementation Plan: Browser Automation Layout

## Overview

基于设计文档，按以下顺序实现：核心类型定义 → 模块注册系统 → 配置持久化 → Main Process 浏览器管理 → IPC 通信 → Vue 组件层 → 集成连接。

## Tasks

- [x] 1. 定义核心类型与基类
  - 创建 `src/types/modules.ts`：定义 `ActionItem`、`ActionModule` 抽象基类、`ConfigField` 抽象基类及 8 种子类、`ConfigModule` 抽象基类
  - 创建 `src/types/browser.ts`：定义 `BrowserPageState`、`BrowserInstanceState` 接口
  - 创建 `src/types/ipc.ts`：定义所有 IPC channel 名称常量和参数/返回值类型
  - _Requirements: 3.1, 3.2, 4.1, 5.1_

- [x] 2. 实现 ModuleRegistry 与内置模块
  - [x] 2.1 实现 `src/modules/registry.ts`：ModuleRegistry 单例，提供 register/get 方法
    - _Requirements: 3.3, 3.4, 4.1_
  - [x] 2.2 为 ModuleRegistry 编写属性测试
    - **Property 1: 模块注册后可被检索**
    - **Property 2: 模块注册顺序保持不变**
    - **Validates: Requirements 3.3, 3.4, 4.1**
  - [x] 2.3 实现 `src/modules/NavigationModule.ts`：继承 ActionModule，声明"导航到登录页"按钮
    - _Requirements: 3.5_
  - [x] 2.4 实现 `src/modules/GeneralConfigModule.ts`：继承 ConfigModule，声明"目标 URL" TextInputField
    - _Requirements: 5.3_
  - [x] 2.5 在 `src/main.ts` 中注册内置模块到 registry
    - _Requirements: 3.3, 4.1_

- [x] 3. 实现配置持久化（ConfigStore）
  - [x] 3.1 实现 `src/stores/configStore.ts`：Pinia store，管理配置数据，通过 IPC 读写 config.json
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - [x] 3.2 为 ConfigStore 编写属性测试
    - **Property 3: 配置数据 round-trip**
    - **Property 4: 配置 JSON 结构为嵌套格式**
    - **Property 5: 缺失配置使用默认值**
    - **Validates: Requirements 6.1, 6.3, 6.5, 6.4**

- [x] 4. 实现 Main Process 浏览器实例管理
  - [x] 4.1 实现 `electron/browserInstanceManager.ts`：BrowserInstanceManager 类
    - 使用 `playwright-core` 的 `chromium.launchPersistentContext`
    - 缓存目录分配逻辑：`cache/ctx{N}`，自动创建目录
    - 支持 createInstance、closeInstance、createPage、closePage、navigate
    - _Requirements: 6b.1, 6b.2, 6b.3, 6b.4, 7.1, 7.2_
  - [x] 4.2 为 BrowserInstanceManager 编写属性测试
    - **Property 6: 浏览器实例缓存目录唯一性**
    - **Property 7: 销毁实例后缓存目录保留**
    - **Property 8: 实例生命周期一致性**
    - **Validates: Requirements 6b.1, 6b.4, 7.1, 7.2**

- [x] 5. 实现 Main Process IPC handlers 与 ConfigFileManager
  - [x] 5.1 实现 `electron/configFileManager.ts`：读写 config.json 文件
    - _Requirements: 6.1, 6.2, 6.3, 6.4_
  - [x] 5.2 在 `electron/main.ts` 中注册所有 IPC handlers
    - 注册 `browser:*` 系列 handler（委托给 BrowserInstanceManager）
    - 注册 `config:load`、`config:save` handler（委托给 ConfigFileManager）
    - 注册 `dialog:openFile` handler（使用 Electron dialog）
    - _Requirements: 6.1, 6b.1, 7.1, 7.2_

- [x] 6. 检查点 - 确保所有测试通过，如有问题请告知

- [x] 7. 实现 Renderer 侧 BrowserInstanceStore
  - [x] 7.1 实现 `src/stores/browserInstanceStore.ts`：Pinia store，通过 IPC 管理实例状态
    - _Requirements: 7.1, 7.2, 7b.1, 7b.3_
  - [x] 7.2 为 BrowserInstanceStore 编写属性测试
    - **Property 9: ActionItem handler 接收正确的 instanceId**
    - **Property 10: 无激活实例时按钮禁用**
    - **Validates: Requirements 8.2, 8.3**

- [x] 8. 实现 Vue 组件 - Sidebar
  - [x] 8.1 实现 `src/components/TabControl.vue`：Tab 切换组件，支持"功能"和"配置"两个 Tab
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [x] 8.2 实现 `src/components/FunctionPanel.vue`：从 registry 读取 ActionModule 列表并渲染
    - 显示当前激活实例名称，无实例时禁用所有按钮
    - _Requirements: 3.3, 3.4, 8.1, 8.3_
  - [x] 8.3 实现 `src/components/ConfigFieldRenderer.vue`：根据 ConfigField.type 动态渲染对应控件
    - 支持全部 8 种字段类型，FileSelectorField 调用 `dialog:openFile` IPC
    - _Requirements: 5.1, 5.2_
  - [x] 8.4 实现 `src/components/ConfigPanel.vue`：从 registry 读取 ConfigModule 列表并渲染
    - 字段值变更时自动触发 ConfigStore.setValue
    - _Requirements: 4.1, 5.2_
  - [x] 8.5 实现 `src/components/Sidebar.vue`：组合 TabControl + FunctionPanel + ConfigPanel
    - _Requirements: 1.1, 1.2, 2.1_

- [x] 9. 实现 Vue 组件 - ViewerArea
  - [x] 9.1 实现 `src/components/InstanceTabBar.vue`：显示实例标签，支持切换/新建/关闭
    - _Requirements: 7.3, 7.4, 7.6, 7.7_
  - [x] 9.2 实现 `src/components/PageTabBar.vue`：显示当前实例的页面标签，支持切换/新建/关闭
    - _Requirements: 7b.1, 7b.2, 7b.3, 7b.4, 7b.5_
  - [x] 9.3 实现 `src/components/WebViewContainer.vue`：为每个 BrowserPage 渲染 `<webview>`，用 v-show 切换
    - 监听 webview 的 `did-start-loading`、`did-finish-load`、`did-fail-load` 事件更新状态
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5_
  - [x] 9.4 实现 `src/components/ViewerArea.vue`：组合 InstanceTabBar + PageTabBar + WebViewContainer
    - _Requirements: 1.2_

- [x] 10. 集成连接 - 更新 App.vue 与初始化逻辑
  - 更新 `src/App.vue`：左右分栏布局，引入 Sidebar 和 ViewerArea
  - 更新 `src/style.css`：全局样式，禁用默认滚动条，设置 html/body 高度 100%
  - 在 App 挂载时：调用 ConfigStore.load() 恢复配置，调用 BrowserInstanceStore.createInstance() 创建默认实例
  - _Requirements: 1.1, 1.3, 1.4, 7.5_

- [x] 11. 最终检查点 - 确保所有测试通过，验证完整功能流程

## Notes

- 标有 `*` 的子任务为可选测试任务，可跳过以加快 MVP 进度
- Playwright 在 Main Process 运行，不在 Renderer 中直接使用
- WebView 需要在 `electron/main.ts` 的 `webPreferences` 中启用 `webviewTag: true`
- `cache/` 目录应加入 `.gitignore`
