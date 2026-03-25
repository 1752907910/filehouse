# Requirements Document

## Introduction

本功能为浏览器自动化工具构建一套任务自动化引擎。该引擎允许用户编写功能模块、将模块组合为脚本、通过全局上下文系统操作任意数量的浏览器实例和页面，并支持定时自动执行。

## Glossary

- **TaskModule（任务模块）**: 封装单一自动化操作的可复用单元，通过标准接口与引擎交互
- **Script（脚本）**: 由多个任务模块步骤组成的有序执行序列
- **ScriptStep（脚本步骤）**: 脚本中的单个执行单元，包含模块ID、参数和执行目标
- **GlobalContext（全局上下文）**: 模块执行时注入的上下文对象，提供对所有实例和页面的访问能力
- **InstanceHandle（实例句柄）**: 对单个浏览器实例的操作封装
- **PageHandle（页面句柄）**: 对单个浏览器页面的操作封装
- **TaskRunner（任务执行器）**: 负责执行脚本、构建上下文、管理并发的核心引擎
- **TaskScheduler（任务调度器）**: 负责定时触发脚本执行的调度系统
- **ModuleRegistry（模块注册表）**: 管理所有已注册任务模块的中心仓库
- **ExecutionLog（执行日志）**: 记录脚本执行过程中产生的日志条目

## Requirements

### Requirement 1: 任务模块系统

**User Story:** As a 开发者, I want to 编写标准化的任务模块, so that 我可以封装可复用的自动化操作并在脚本中调用。

#### Acceptance Criteria

1. THE ModuleRegistry SHALL 提供统一的模块注册接口，允许通过唯一ID注册TaskModule
2. WHEN 注册同名模块时, THE ModuleRegistry SHALL 覆盖已有模块并记录警告日志
3. THE TaskModule SHALL 包含id、name、params定义和execute函数四个必填字段
4. WHEN 模块执行时, THE TaskRunner SHALL 向模块注入GlobalContext和用户参数
5. IF 模块执行抛出异常, THEN THE TaskRunner SHALL 捕获异常、记录错误日志并继续执行后续步骤
6. THE ModuleRegistry SHALL 支持在运行时动态注册和注销模块

### Requirement 2: 全局上下文访问系统

**User Story:** As a 模块开发者, I want to 通过GlobalContext自由访问任意实例和页面, so that 我可以编写操作单个、多个或全部实例的灵活逻辑。

#### Acceptance Criteria

1. THE GlobalContext SHALL 提供getAllInstances()方法返回当前所有浏览器实例的InstanceHandle列表
2. THE GlobalContext SHALL 提供getInstance(instanceId)方法返回指定实例的InstanceHandle
3. THE GlobalContext SHALL 提供randomInstance()方法随机返回一个InstanceHandle
4. THE GlobalContext SHALL 提供randomInstances(n)方法随机返回n个不重复的InstanceHandle
5. THE GlobalContext SHALL 提供findInstances(filter)方法按条件筛选并返回InstanceHandle列表
6. THE GlobalContext SHALL 提供call(moduleId, params)方法在当前上下文中调用其他模块
7. WHEN 调用不存在的模块时, THE GlobalContext SHALL 抛出包含模块ID的描述性错误
8. THE InstanceHandle SHALL 提供getAllPages()、getActivePage()、randomPage()、findPage()方法访问页面
9. THE InstanceHandle SHALL 支持标签系统，提供addTag、removeTag、hasTag、getTags方法
10. THE PageHandle SHALL 提供navigate、waitFor、click、fill、getText、getAttr、exists、eval、screenshot操作方法
11. THE PageHandle SHALL 提供request方法，支持 GET/POST/PUT/DELETE/PATCH，自动携带当前页面的浏览器 cookie
12. WHEN waitFor超时时, THE PageHandle SHALL 抛出包含selector和超时时间的描述性错误

### Requirement 3: 脚本编排系统

**User Story:** As a 用户, I want to 将多个模块组合为脚本并配置执行参数, so that 我可以定义复杂的自动化工作流。

#### Acceptance Criteria

1. THE Script SHALL 包含id、name、steps数组三个必填字段
2. THE ScriptStep SHALL 支持target字段指定执行目标：all（所有实例）、single（指定实例）、random（随机N个）、filter（按标签）、global（模块自决）
3. WHEN target未指定时, THE TaskRunner SHALL 默认使用global模式由模块自行决定操作目标
4. THE Script SHALL 支持串行执行步骤（前一步完成后执行下一步）
5. WHEN 某步骤执行失败时, THE TaskRunner SHALL 根据步骤的continueOnError配置决定是否继续执行
6. THE TaskRunner SHALL 将前一步骤的返回值通过GlobalContext的prevResult字段传递给下一步骤
7. THE Script SHALL 支持持久化保存到本地JSON文件
8. WHEN 加载脚本文件时, THE TaskRunner SHALL 验证脚本格式并在格式错误时返回描述性错误

### Requirement 4: 并发执行控制

**User Story:** As a 用户, I want to 对多个实例并发执行同一操作, so that 可以高效地批量处理所有实例。

#### Acceptance Criteria

1. WHEN target为all或random时, THE TaskRunner SHALL 对目标实例并发执行当前步骤
2. THE TaskRunner SHALL 使用Promise.allSettled确保单个实例失败不影响其他实例继续执行
3. WHEN 并发执行完成时, THE TaskRunner SHALL 收集所有实例的执行结果和错误信息
4. THE TaskRunner SHALL 支持配置最大并发数限制，默认不限制
5. WHILE 脚本执行中, THE TaskRunner SHALL 维护每个实例的独立执行状态

### Requirement 5: 定时调度系统

**User Story:** As a 用户, I want to 为脚本配置定时执行计划, so that 自动化任务可以在指定时间自动运行。

#### Acceptance Criteria

1. THE TaskScheduler SHALL 支持基于间隔时间（毫秒）的定时触发
2. THE TaskScheduler SHALL 支持基于cron表达式的定时触发
3. WHEN 定时触发时, THE TaskScheduler SHALL 调用TaskRunner执行对应脚本
4. THE TaskScheduler SHALL 支持启用和禁用单个调度计划
5. WHEN 上一次执行尚未完成时, THE TaskScheduler SHALL 跳过本次触发并记录日志
6. THE TaskScheduler SHALL 支持持久化保存调度配置到本地文件
7. WHEN 应用启动时, THE TaskScheduler SHALL 自动恢复并启动所有已启用的调度计划

### Requirement 6: 执行日志系统

**User Story:** As a 用户, I want to 查看脚本执行的详细日志, so that 我可以监控执行状态和排查问题。

#### Acceptance Criteria

1. THE TaskRunner SHALL 为每次脚本执行生成唯一的executionId
2. WHEN 模块执行时, THE GlobalContext SHALL 提供log(message, instanceId?)方法记录日志
3. THE ExecutionLog SHALL 包含时间戳、级别、消息、executionId、instanceId（可选）字段
4. THE TaskRunner SHALL 通过IPC将执行日志实时推送到调试面板
5. WHEN 脚本执行完成时, THE TaskRunner SHALL 推送包含成功/失败统计的汇总日志

### Requirement 7: UI管理界面

**User Story:** As a 用户, I want to 通过界面管理脚本和调度计划, so that 不需要手动编辑配置文件。

#### Acceptance Criteria

1. THE ScriptEditor SHALL 显示所有已保存脚本的列表
2. WHEN 用户创建或编辑脚本时, THE ScriptEditor SHALL 提供步骤的可视化编排界面
3. THE ScriptEditor SHALL 显示所有已注册模块供用户选择添加到步骤
4. THE SchedulePanel SHALL 允许为每个脚本配置定时执行计划
5. THE FunctionPanel SHALL 显示脚本执行状态和实时日志输出
6. WHEN 用户手动触发脚本时, THE FunctionPanel SHALL 立即开始执行并显示进度
