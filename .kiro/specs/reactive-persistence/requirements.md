# Requirements Document

## Introduction

重构持久化基类（`PersistentFileManager`），引入响应式 ref + 防抖写入机制。
每个管理器通过声明 `name` 字段自动确定文件路径，内部数据以 `ref` 形式暴露，
外部直接修改 `ref.value` 即可触发防抖 IO，2 秒内无新变化才真正写盘。

## Glossary

- **PersistentFileManager**: 持久化管理器基类，提供 ref + 防抖写入能力
- **name**: 子类声明的标识符，决定 JSON 文件名（`{appRoot}/{name}.json`）
- **ref**: 内存中持有当前数据的可观察引用对象（`{ value: T | null }`）
- **debounce timer**: 防抖计时器，每次 ref 变化后重置，2 秒后触发实际写入
- **FileWriteQueue**: 全局串行写入队列，防止并发写同一文件
- **drain**: 程序退出前强制刷新所有待写任务

## Requirements

### Requirement 1: name 驱动的文件路径

**User Story:** As a developer, I want each manager to declare only a `name`, so that the file path is derived automatically without hardcoding.

#### Acceptance Criteria

1. THE `PersistentFileManager` SHALL derive `filePath` as `path.join(appRoot, '{name}.json')`
2. WHEN a subclass declares `protected readonly name: string`, THE base class SHALL use it to construct `filePath`
3. THE base class constructor SHALL accept `appRoot: string` so subclasses pass it via `super(appRoot)`

### Requirement 2: ref 响应式数据持有

**User Story:** As a developer, I want the manager to expose a `ref` so I can read and write data without calling separate load/save methods.

#### Acceptance Criteria

1. THE `PersistentFileManager` SHALL expose a `readonly ref: { value: T | null }` property
2. WHEN the manager is constructed, THE `ref.value` SHALL be initialized by reading the file synchronously (or `null` if absent)
3. WHEN external code sets `ref.value = newData`, THE manager SHALL schedule a debounced write

### Requirement 3: 防抖写入（2 秒）

**User Story:** As a developer, I want writes to be debounced so that rapid successive changes result in only one disk write.

#### Acceptance Criteria

1. WHEN `ref.value` is assigned, THE `PersistentFileManager` SHALL reset a 2-second debounce timer
2. WHEN the debounce timer fires, THE `PersistentFileManager` SHALL enqueue the current `ref.value` into `FileWriteQueue`
3. WHEN `ref.value` is assigned multiple times within 2 seconds, THE `PersistentFileManager` SHALL enqueue only once (the latest value)
4. IF `ref.value` is `null` when the timer fires, THE `PersistentFileManager` SHALL skip the write

### Requirement 4: drain 支持（退出前刷新）

**User Story:** As a developer, I want pending debounced writes to be flushed immediately on app quit so no data is lost.

#### Acceptance Criteria

1. THE `PersistentFileManager` SHALL expose a `flush(): Promise<void>` method that cancels the debounce timer and immediately enqueues the current value
2. WHEN `app.before-quit` fires, THE main process SHALL call `flush()` on all managers before calling `FileWriteQueue.drain()`

### Requirement 5: 子类简化

**User Story:** As a developer, I want subclasses to be minimal — just declare `name` and the data type.

#### Acceptance Criteria

1. A subclass SHALL only need to declare `protected readonly name` and call `super(appRoot)`
2. THE subclass SHALL NOT need to implement `load()` or `save()` — access is via `ref.value`
3. WHERE a subclass needs a typed accessor, THE subclass MAY expose a getter that returns `this.ref.value as T`
