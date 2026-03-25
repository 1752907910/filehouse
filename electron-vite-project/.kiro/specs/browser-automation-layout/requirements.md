# Requirements Document

## Introduction

本功能为浏览器自动化桌面应用（Electron + Vue 3 + TypeScript + Playwright）提供基础 UI 布局、模块化扩展系统、多浏览器实例并行管理，以及配置持久化存储。

左侧 Sidebar 使用 Tab 控件分为"功能"和"配置"两个面板，基于类继承的声明式注册系统自动渲染 UI。右侧 ViewerArea 顶部为实例标签栏，下方为当前激活实例的 WebView。配置数据以 JSON 格式持久化保存到本地文件。

## Glossary

- **App**: 整个 Electron 桌面应用
- **Sidebar**: 左侧面板（固定宽度），包含 TabControl
- **TabControl**: Sidebar 内的标签页控件，含"功能"和"配置"两个 Tab
- **FunctionPanel**: "功能" Tab 内容区，自动渲染所有已注册的 ActionModule
- **ConfigPanel**: "配置" Tab 内容区，自动渲染所有已注册的 ConfigModule
- **ActionModule**: 功能模块基类，子类声明按钮列表，注册后自动渲染到 FunctionPanel
- **ConfigModule**: 配置模块基类，子类声明配置字段列表，注册后自动渲染到 ConfigPanel
- **ConfigField**: 配置字段基类，具体类型包括 TextInput、FileSelector、MultilineText、Checkbox、Select、MultiSelect、BoolToggle、List
- **ModuleRegistry**: 全局模块注册表，管理所有 ActionModule 和 ConfigModule 实例
- **BrowserInstance**: 一个独立的浏览器进程实例，拥有独立的 Playwright Browser 对象、WebView 和运行状态
- **BrowserInstanceManager**: 管理所有 BrowserInstance 的生命周期（创建、销毁、切换）
- **ViewerArea**: 右侧页面展示区，顶部为实例标签栏，下方为当前激活实例的 WebView
- **InstanceTabBar**: ViewerArea 顶部的实例标签栏，显示所有 BrowserInstance 并支持切换和新建
- **PageTabBar**: ViewerArea 底部的页面标签栏，显示当前激活 BrowserInstance 内的所有页面（Page），支持切换和新建页面
- **BrowserPage**: 单个 BrowserInstance 内的一个页面（对应 Playwright 的 Page 对象），每个页面有独立的 WebView
- **WebView**: Electron 的 `<webview>` 标签，每个 BrowserPage 对应一个独立 WebView
- **ConfigStore**: 配置持久化存储模块，负责将配置数据读写为本地 JSON 文件

## Requirements

### Requirement 1: 整体页面布局

**User Story:** As a 自动化操作员, I want 清晰的左右分栏布局，右侧顶部依次为实例标签栏和页面标签栏, so that 我可以同时管理多个浏览器实例及其页面。

#### Acceptance Criteria

1. THE App SHALL 以左右分栏方式渲染界面：左侧为 Sidebar（固定 260px），右侧为 ViewerArea（占满剩余宽度）
2. THE ViewerArea SHALL 从上到下分为三部分：InstanceTabBar（约 36px）、PageTabBar（约 36px）、WebView 展示区（占满剩余高度）
3. WHILE 应用运行时，THE App SHALL 保持 Sidebar、InstanceTabBar、PageTabBar 和 WebView 展示区始终可见
4. THE App SHALL 禁用默认窗口滚动条，各区域独立管理自身滚动

### Requirement 2: Sidebar Tab 控件

**User Story:** As a 自动化操作员, I want Sidebar 使用 Tab 控件区分功能和配置, so that 界面清晰且易于扩展。

#### Acceptance Criteria

1. THE Sidebar SHALL 包含一个 TabControl，显示"功能"和"配置"两个 Tab
2. WHEN 用户点击"功能" Tab, THE Sidebar SHALL 显示 FunctionPanel
3. WHEN 用户点击"配置" Tab, THE Sidebar SHALL 显示 ConfigPanel
4. THE TabControl SHALL 默认激活"功能" Tab
5. WHILE 切换 Tab 时, THE App SHALL 保持 ViewerArea 内容不变

### Requirement 3: ActionModule 基类与注册机制

**User Story:** As a 开发者, I want 通过继承 ActionModule 基类并声明按钮，注册后自动出现在功能面板, so that 添加新功能无需修改任何 UI 组件代码。

#### Acceptance Criteria

1. THE ActionModule 基类 SHALL 提供 `name: string` 属性和 `actions: ActionItem[]` 属性
2. THE ActionItem SHALL 包含 `label: string` 和 `handler: (instanceId: string) => void`
3. WHEN 一个 ActionModule 子类实例被注册到 ModuleRegistry, THE FunctionPanel SHALL 自动渲染该模块的名称和所有按钮
4. THE FunctionPanel SHALL 按注册顺序依次渲染各 ActionModule，每个模块显示为独立分组带标题
5. THE App SHALL 内置一个 `NavigationModule`，包含"导航到登录页"按钮，点击后当前激活的 BrowserInstance 加载 `http://fxg.jinritemai.com/login/common`

### Requirement 4: ConfigModule 基类与注册机制

**User Story:** As a 开发者, I want 通过继承 ConfigModule 基类并声明配置字段，注册后自动出现在配置面板, so that 各模块可以独立声明自己的配置项而无需修改 UI 代码。

#### Acceptance Criteria

1. THE ConfigModule 基类 SHALL 提供 `name: string` 属性和 `fields: ConfigField[]` 属性
2. WHEN 一个 ConfigModule 子类实例被注册到 ModuleRegistry, THE ConfigPanel SHALL 自动渲染该模块的名称和所有配置字段
3. THE ConfigPanel SHALL 按注册顺序依次渲染各 ConfigModule，每个模块显示为独立分组带标题

### Requirement 5: ConfigField 预制字段类型

**User Story:** As a 开发者, I want 使用预制的配置字段类型声明配置项, so that 常见配置场景无需重复实现 UI 组件。

#### Acceptance Criteria

1. THE System SHALL 提供以下预制 ConfigField 子类：
   - `TextInputField`：单行文本输入框
   - `FileSelectorField`：文件路径选择器（含浏览按钮，通过 Electron dialog 选择）
   - `MultilineTextField`：多行文本输入框
   - `CheckboxField`：单个复选框（布尔值）
   - `SelectField`：下拉单选框（含选项列表）
   - `MultiSelectField`：多选框（含选项列表）
   - `BoolToggleField`：开关切换器（布尔值）
   - `ListField`：可增删条目的列表
2. WHEN ConfigModule 声明 ConfigField 列表时, THE ConfigPanel SHALL 根据字段类型自动渲染对应的 UI 控件并自动排版
3. THE App SHALL 内置一个 `GeneralConfigModule`，包含一个 `TextInputField` 类型的"目标 URL"字段，默认值为 `http://fxg.jinritemai.com/login/common`

### Requirement 6: 配置持久化存储

**User Story:** As a 自动化操作员, I want 配置数据在应用重启后仍然保留, so that 不需要每次重新输入配置。

#### Acceptance Criteria

1. THE ConfigStore SHALL 将所有 ConfigModule 的字段值序列化为 JSON 格式，保存到本地文件（路径：应用数据目录下的 `config.json`）
2. WHEN 用户修改任意 ConfigField 的值时, THE ConfigStore SHALL 自动将最新配置写入 `config.json`
3. WHEN App 启动时, THE ConfigStore SHALL 读取 `config.json` 并将保存的值恢复到对应的 ConfigField
4. IF `config.json` 不存在或解析失败, THEN THE ConfigStore SHALL 使用各 ConfigField 声明的默认值
5. THE ConfigStore SHALL 以模块 ID 为键、字段 ID 为子键的嵌套 JSON 结构存储配置，例如：`{ "generalConfig": { "targetUrl": "http://..." } }`

### Requirement 6b: BrowserInstance 持久化缓存路径

**User Story:** As a 自动化操作员, I want 每个浏览器实例使用独立的持久化缓存目录, so that 各实例的 Cookie、Session 等数据互相隔离且在重启后保留。

#### Acceptance Criteria

1. THE BrowserInstanceManager SHALL 为每个 BrowserInstance 分配独立的缓存目录，路径格式为项目根目录下的 `cache/ctx{N}`（N 为实例序号，从 1 开始，例如 `cache/ctx1`、`cache/ctx2`）
2. WHEN 创建 BrowserInstance 时, THE BrowserInstanceManager SHALL 使用该实例的缓存目录路径初始化 Playwright 的持久化上下文（`launchPersistentContext`）
3. IF 缓存目录不存在, THEN THE BrowserInstanceManager SHALL 自动创建该目录
4. WHEN 销毁 BrowserInstance 时, THE BrowserInstanceManager SHALL 关闭浏览器上下文但保留缓存目录（不删除数据）

### Requirement 7: 多浏览器实例管理

**User Story:** As a 自动化操作员, I want 同时运行多个独立的浏览器实例，每个实例支持多个页面, so that 可以并行处理多个自动化任务而互不干扰。

#### Acceptance Criteria

1. THE BrowserInstanceManager SHALL 支持创建多个独立的 BrowserInstance，每个实例拥有独立的浏览器进程和状态
2. THE BrowserInstanceManager SHALL 支持销毁指定的 BrowserInstance 并释放其所有资源（包括所有 BrowserPage）
3. THE InstanceTabBar SHALL 显示所有 BrowserInstance 的标签，每个标签显示实例名称和关闭按钮
4. WHEN 用户点击 InstanceTabBar 中的实例标签, THE ViewerArea SHALL 切换显示该实例对应的激活页面
5. THE App SHALL 在启动时自动创建一个默认 BrowserInstance（名称为"实例 1"）并自动创建一个默认 BrowserPage
6. WHEN 用户点击 InstanceTabBar 中的"+"按钮, THE BrowserInstanceManager SHALL 创建新 BrowserInstance 并自动激活
7. IF 用户关闭一个 BrowserInstance, THEN THE ViewerArea SHALL 自动切换到相邻实例；IF 无其他实例, THEN THE ViewerArea SHALL 显示占位提示

### Requirement 7b: 页面标签栏管理

**User Story:** As a 自动化操作员, I want 在每个浏览器实例内管理多个页面, so that 可以在同一实例内并行查看多个页面。

#### Acceptance Criteria

1. THE PageTabBar SHALL 显示当前激活 BrowserInstance 内所有 BrowserPage 的标签，每个标签显示页面标题（或 URL）和关闭按钮
2. WHEN 用户点击 PageTabBar 中的页面标签, THE ViewerArea SHALL 切换显示该 BrowserPage 对应的 WebView
3. WHEN 用户点击 PageTabBar 中的"+"按钮, THE BrowserInstanceManager SHALL 在当前激活实例内创建新 BrowserPage 并自动激活
4. WHEN 用户切换 InstanceTabBar 中的实例时, THE PageTabBar SHALL 更新显示新激活实例的页面列表
5. IF 用户关闭一个 BrowserPage, THEN THE PageTabBar SHALL 自动切换到相邻页面；IF 无其他页面, THEN THE ViewerArea SHALL 显示占位提示

### Requirement 8: BrowserInstance 与 ActionModule 的联动

**User Story:** As a 自动化操作员, I want 功能按钮的操作作用于当前选中的浏览器实例, so that 我可以精确控制每个实例的行为。

#### Acceptance Criteria

1. THE FunctionPanel SHALL 显示当前激活的 BrowserInstance 名称
2. WHEN 用户点击 ActionModule 中的按钮, THE ActionModule SHALL 将当前激活的 BrowserInstance ID 传递给对应的 handler
3. WHILE 没有激活的 BrowserInstance 时, THE FunctionPanel SHALL 禁用所有 ActionModule 按钮

### Requirement 9: ViewerArea WebView 展示

**User Story:** As a 自动化操作员, I want 在应用内嵌入真实浏览器视图, so that 我可以直接观察目标网页。

#### Acceptance Criteria

1. THE ViewerArea SHALL 为每个 BrowserPage 维护一个独立的 WebView 组件（通过 v-show 切换，避免重复加载）
2. THE ViewerArea SHALL 在无页面时显示占位提示文字"请在左侧选择操作"
3. WHEN 页面正在加载时, THE ViewerArea SHALL 在 WebView 上方显示加载状态遮罩
4. IF 页面加载失败, THEN THE ViewerArea SHALL 显示错误提示信息
5. WHILE WebView 加载页面时, THE App SHALL 允许用户继续使用 Sidebar 功能
