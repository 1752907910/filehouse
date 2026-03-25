# Implementation Plan: Task Automation Engine

## Overview

按层次递进实现：核心类型定义 → 模块基类体系 → 全局上下文系统 → 执行引擎 → 调度器 → UI 集成。

## Tasks

- [x] 1. 核心类型与接口定义
  - 创建 `electron/tasks/types.ts`，定义 ModuleParam、TaskModule 接口、LogEntry、ExecutionResult、StepResult、Script、ScriptStep、StepTarget、ScheduleConfig 所有类型
  - 创建 `electron/tasks/errors.ts`，定义 ModuleNotFoundError、InstanceNotFoundError、PageNotReadyError、TimeoutError 自定义错误类
  - _Requirements: 1.3, 2.7, 2.11, 3.1, 3.2, 5.1, 6.3_

- [x] 2. BaseModule 基类与三种子类型
  - [x] 2.1 实现 `electron/tasks/BaseModule.ts`
    - 实现 BaseModule 抽象基类，包含 ctx 注入、所有快捷方法（getAllInstances、forAllInstances、forRandomInstances、log/warn/error、sleep、fs、path）
    - execute() 方法注入 ctx 后调用 run()
    - _Requirements: 1.4_
  - [x] 2.2 实现三种子类型
    - ActionModule：添加 buttonLabel、buttonIcon、group 字段
    - ServiceModule：添加 isRunning 状态、start/stop 方法、run() 代理
    - ConfigModule：run() 直接返回 params
    - _Requirements: 1.3, 7.1_
  - [x] 2.3 为 BaseModule 编写属性测试
    - **Property 7: continueOnError 隔离性**
    - **Validates: Requirements 3.5**

- [x] 3. ModuleRegistry
  - 实现 `electron/tasks/ModuleRegistry.ts`
  - register、unregister、get、getAll、has 方法
  - 重复注册时覆盖并记录警告
  - _Requirements: 1.1, 1.2, 1.6_
  - [x] 3.1 为 ModuleRegistry 编写属性测试
    - **Property 1: 模块注册唯一性**
    - **Validates: Requirements 1.1, 1.2**

- [x] 4. PageHandle（Playwright CDP 集成）
  - [x] 4.1 实现 `electron/tasks/PageHandle.ts`
    - 懒初始化 Playwright Page（通过 CDP connectOverCDP）
    - 实现 navigate、waitFor、click、fill、getText、getAttr、exists、eval、screenshot
    - _Requirements: 2.10, 2.11_
  - [x] 4.2 实现 request 方法
    - 使用 Playwright APIRequestContext，自动携带浏览器 cookie
    - 支持 GET/POST/PUT/DELETE/PATCH，JSON body 自动序列化
    - _Requirements: 2.11 (接口请求扩展)_
  - [x] 4.3 在 BrowserContext 中开启远程调试端口
    - 每个实例创建时分配独立调试端口，存入 BrowserContext
    - electron/main.ts 中为 webview 的 partition session 启用 CDP
    - _Requirements: 2.10_

- [x] 5. InstanceHandle
  - 实现 `electron/tasks/InstanceHandle.ts`
  - getAllPages、getActivePage、randomPage、findPage 方法
  - 标签系统：addTag、removeTag、hasTag、getTags
  - _Requirements: 2.8, 2.9_

- [x] 6. GlobalContext
  - [x] 6.1 实现 `electron/tasks/GlobalContext.ts`
    - getAllInstances、getInstance、randomInstance、randomInstances、findInstances
    - call() 方法调用其他模块
    - log/warn/error 方法，写入 LogEntry 并触发 onLog 回调
    - prevResult 字段传递上一步结果
    - _Requirements: 2.1-2.7, 6.2_
  - [x] 6.2 为 GlobalContext 编写属性测试
    - **Property 2: GlobalContext 实例完整性**
    - **Property 3: randomInstances 不重复性**
    - **Validates: Requirements 2.1, 2.4**

- [x] 7. ScriptStore（持久化）
  - 实现 `electron/tasks/ScriptStore.ts`
  - saveScript、loadScript、loadAll、deleteScript
  - saveSchedules、loadSchedules
  - 存储路径：`{appRoot}/tasks/scripts.json`、`{appRoot}/tasks/schedules.json`
  - _Requirements: 3.7, 5.6_
  - [x] 7.1 为 ScriptStore 编写属性测试
    - **Property 5: 脚本持久化往返一致性**
    - **Property 6: 调度配置持久化往返一致性**
    - **Validates: Requirements 3.7, 5.6**

- [x] 8. TaskRunner（执行引擎）
  - [x] 8.1 实现 `electron/tasks/TaskRunner.ts` 核心执行逻辑
    - 生成 executionId，构建 GlobalContext，串行执行步骤
    - 根据 step.target 决定执行目标（global/all/single/random/filter）
    - 收集 StepResult，处理 continueOnError
    - prevResult 在步骤间传递
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 4.1_
  - [x] 8.2 实现并发控制
    - Promise.allSettled 并发执行多实例
    - 收集每个实例的结果和错误
    - _Requirements: 4.1, 4.2, 4.3_
  - [x] 8.3 实现日志推送
    - onLog 回调实时推送 LogEntry
    - 执行完成后推送汇总结果（onDone）
    - _Requirements: 6.1, 6.4, 6.5_
  - [x] 8.4 为 TaskRunner 编写属性测试
    - **Property 4: 并发执行结果完整性**
    - **Property 7: continueOnError 隔离性**
    - **Property 8: 执行日志 executionId 一致性**
    - **Validates: Requirements 4.1, 4.3, 3.5, 6.1**

- [x] 9. Checkpoint — 确保所有测试通过，询问用户是否有问题

- [x] 10. TaskScheduler（定时调度）
  - 实现 `electron/tasks/TaskScheduler.ts`
  - 基于 setInterval 的间隔触发
  - addSchedule、removeSchedule、enableSchedule、disableSchedule、getAll
  - 上次未完成时跳过并记录 warn 日志
  - start() 恢复所有已启用调度，stop() 清理所有定时器
  - _Requirements: 5.1, 5.3, 5.4, 5.5, 5.7_

- [x] 11. IPC 接入（main.ts 集成）
  - 在 `electron/main.ts` 中初始化 ModuleRegistry、TaskRunner、TaskScheduler、ScriptStore
  - 注册 IPC handlers：
    - `task:runScript` → TaskRunner.run()
    - `task:stopScript` → TaskRunner.stop()
    - `task:getScripts` → ScriptStore.loadAll()
    - `task:saveScript` → ScriptStore.saveScript()
    - `task:deleteScript` → ScriptStore.deleteScript()
    - `task:getModules` → ModuleRegistry.getAll()
    - `task:getSchedules` → TaskScheduler.getAll()
    - `task:saveSchedule` → TaskScheduler.addSchedule()
    - `task:removeSchedule` → TaskScheduler.removeSchedule()
    - `task:toggleSchedule` → TaskScheduler.enable/disableSchedule()
  - TaskRunner.onLog → push `task:logEntry` 到所有窗口
  - TaskRunner.onDone → push `task:executionDone` 到所有窗口
  - 应用启动时调用 TaskScheduler.start() 恢复调度
  - _Requirements: 5.7, 6.4_

- [x] 12. 更新 IPC 类型常量
  - 在 `src/types/ipc.ts` 中添加所有 task:xxx 常量
  - _Requirements: 7.1_

- [x] 13. ConfigFieldRenderer 扩展
  - 更新 `src/components/ConfigFieldRenderer.vue`
  - 支持新增的 param 类型：filepath、dirpath、textarea、list、json、multiselect
  - filepath/dirpath 调用 `dialog:openFile` IPC
  - _Requirements: 7.2_

- [x] 14. FunctionPanel 集成 ActionModule 按钮
  - 更新 `src/components/FunctionPanel.vue`
  - 启动时通过 `task:getModules` 获取所有 ActionModule
  - 按 group 分组渲染按钮
  - 点击按钮弹出配置表单（复用 ConfigFieldRenderer），确认后调用 `task:runScript`
  - 显示执行状态和实时日志（监听 `task:logEntry`）
  - _Requirements: 7.1, 7.3, 7.6_

- [x] 15. ScriptEditor 组件
  - 创建 `src/components/ScriptEditor.vue`
  - 脚本列表 + 新建/编辑/删除
  - 步骤编排：选择模块、配置参数、设置 target 和 continueOnError
  - _Requirements: 7.1, 7.2, 7.3_

- [x] 16. SchedulePanel 组件
  - 创建 `src/components/SchedulePanel.vue`
  - 为脚本配置定时执行（intervalMs）
  - 启用/禁用开关，显示上次/下次执行时间
  - _Requirements: 7.4_

- [x] 17. Checkpoint — 确保所有测试通过，端到端验证完整流程

## Notes

- 所有属性测试使用 fast-check，最少 100 次迭代，全部为必须实现
- ServiceModule 的 stop() 通过 isRunning 标志位优雅退出，不强制终止
- 所有属性测试使用 fast-check，最少 100 次迭代
