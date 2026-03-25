# Architecture Refactor Tasks

## 原则
- 所有修复保持原有功能完整
- 只改实现方式，不砍功能
- 每个任务独立可验证

---

## Tasks

### 阶段一：模块层（低风险，不影响框架）

- [x] 1. M2 — 删除 FillRejectFormModule 里的 `(this.ctx as any)`
  - `(this.ctx as any).getModuleConfig(...)` 改为 `this.getModuleConfig(...)`
  - 文件：`electron/modules/doudian/FillRejectFormModule.ts`

- [x] 2. M6 — 删除 OpenRejectPagesModule._openBatch 多余的 intersection type
  - 参数类型 `DoudianRejectState & { ... }` 改为直接 `DoudianRejectState`
  - 文件：`electron/modules/doudian/OpenRejectPagesModule.ts`

- [x] 3. M3 — 提取 doudian 共享类型到独立文件
  - 新建 `electron/modules/doudian/types.ts`
  - 将 `DoudianRejectState`、`DOUDIAN_STORE_KEY`、`doudianDefaults` 从 `ReadTotalCountModule.ts` 迁移进去
  - 所有 doudian 模块改为从 `types.ts` import
  - `ReadTotalCountModule.ts` 保留模块逻辑，从 `types.ts` re-export 保持向后兼容

- [x] 4. M4 — 将 _openBatch 提取为工具函数，消除跨模块直接调用
  - 将 `_openBatch` 逻辑移入 `electron/modules/doudian/utils.ts`
  - `OpenRejectPagesModule` 和 `ProcessRejectBatchModule` 都改为调用工具函数
  - 删除 `OpenRejectPagesModule` 上的 public `_openBatch` 方法

- [x] 5. M1 — 修复 ProcessRejectBatchModule 绕过 execute() 注入 ctx
  - 将 `fillForm` 相关逻辑提取为 `doudian/utils.ts` 里的独立函数（不依赖模块实例）
  - `ProcessRejectBatchModule` 直接调用工具函数，不再 `new FillRejectFormModule()`
  - `FillRejectFormModule.run()` 也改为调用同一工具函数
  - 保持 `FillRejectFormModule` 作为独立可执行模块的功能不变

- [x] 6. M5 — 修复 NavigateModule 在 single scope 下遍历所有实例的语义矛盾
  - 改为 `target: global`，模块自己管理所有实例（与 doudian 模块风格一致）
  - 或保持 `target: single` 但只操作当前 scope 的单个实例
  - 保持导航功能不变

---

### 阶段二：框架层（中等风险，需要仔细测试）

- [x] 7. F4 — 消除 main.ts 里 task:getModules 的 `as any`
  - 在 `types.ts` 的 `TaskModule` 接口加入可选字段：`buttonLabel?`、`buttonIcon?`、`group?`、`calls?`
  - `main.ts` 里的 `(m as any).xxx` 全部改为直接访问
  - 不改变 IPC 返回的数据结构

- [x] 8. F5 — 修复 TaskScheduler._persist fire-and-forget 可能丢数据
  - `_persist` 改为返回 `Promise<void>`，内部 `await` 写入
  - 在 `before-quit` 的 flush 流程中加入 `await taskScheduler.flush()`
  - 保持调度功能不变

- [x] 9. F1 — 消除 types.ts 里的 `AnyGlobalContext = any`
  - 在 `types.ts` 新增 `IExecutionScope` 接口，声明模块实际需要的方法
  - `ExecutionScope` 实现 `IExecutionScope`
  - `TaskModule.execute` 参数类型改为 `IExecutionScope`
  - `BaseModule.execute` 和 `ctx` 字段类型同步更新

---

### 阶段三：CDP 层（高风险，需要运行时验证）

- [x] 10. F2 — 修复 CdpBridge.getPage 用 URL 匹配导致多标签页错乱
  - 改用 CDP `Target.getTargetInfo` 获取 targetId 精确匹配
  - 建立 `wcId → targetId` 的映射缓存
  - 保持 `getPage(wcId)` 接口不变，内部实现替换
  - 保持所有 Playwright 操作功能不变

- [x] 11. F3 — CdpBridge 从纯静态类改为可注入实例（可选，低优先级）
  - 改为普通类，`GlobalContext` 持有单例
  - `PageHandle` 通过构造函数接收 `CdpBridge` 实例
  - 保持所有 CDP 操作功能不变

---

## 执行顺序建议

1 → 2 → 3 → 4 → 5（M 系列顺序执行，3 要在 4/5 之前因为后者依赖新的 types.ts）
6 独立执行
7 → 8 → 9（F 系列，9 依赖 7 的接口扩展）
10 → 11（CDP 系列，最后执行）
