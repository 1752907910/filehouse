# 架构文档

## 总览

本项目是一个基于 Electron + Vue 3 的多实例浏览器自动化平台。
主进程（Node.js）是唯一权威，持有所有状态和执行能力；渲染进程（Vue）是只读镜像，通过 IPC 发送指令。

---

## 整体架构图

```
┌─────────────────────────────────────────────────────────────────┐
│                        Renderer Process (Vue 3)                  │
│                                                                   │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │InstanceTabBar│  │ FunctionPanel│  │    ConfigPanel        │   │
│  │ PageTabBar   │  │ (模块执行)    │  │  (模块参数配置)       │   │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────┘   │
│         │                 │                      │               │
│  ┌──────▼─────────────────▼──────────────────────▼───────────┐  │
│  │              Pinia Stores (只读镜像)                        │  │
│  │  browserInstanceStore  │  configStore                      │  │
│  └──────────────────────────────────────────────────────────┬─┘  │
│                                                             │    │
│                    IPC invoke / on                          │    │
└─────────────────────────────────────────────────────────────┼────┘
                                                              │
                         IPC Bridge (preload.ts)              │
                                                              │
┌─────────────────────────────────────────────────────────────▼────┐
│                        Main Process (Node.js)                     │
│                                                                   │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │                      main.ts (入口)                         │  │
│  │  注册 IPC handlers，连接所有子系统                           │  │
│  └──┬──────────┬──────────────┬──────────────┬───────────────┘  │
│     │          │              │              │                   │
│  ┌──▼──┐  ┌───▼────┐  ┌──────▼──────┐  ┌───▼──────────────┐   │
│  │Brow-│  │Config  │  │ GlobalContext│  │  TaskScheduler   │   │
│  │ser  │  │File    │  │ (全局单例)   │  │  (定时调度)       │   │
│  │Inst-│  │Manager │  └──────┬──────┘  └──────────────────┘   │
│  │ance │  └────────┘         │                                  │
│  │Mana-│                ┌────▼──────────────────────────────┐  │
│  │ger  │                │  TaskRunner  │  ModuleRegistry    │  │
│  └──┬──┘                │  (执行引擎)  │  (模块注册表)       │  │
│     │                   └────┬─────────────────────────────┘  │
│  ┌──▼──────────────┐         │                                  │
│  │  BrowserContext │    ┌────▼──────────────────────────────┐  │
│  │  (单实例状态)    │    │  BaseModule / ActionModule        │  │
│  └──┬──────────────┘    │  ServiceModule / ConfigModule     │  │
│     │                   │  (业务模块基类)                    │  │
│  ┌──▼──────────────┐    └───────────────────────────────────┘  │
│  │  InstanceHandle │                                            │
│  │  PageHandle     │    ┌───────────────────────────────────┐  │
│  │  CdpBridge      │    │  PersistentFileManager (基类)      │  │
│  └─────────────────┘    │  FileWriteQueue (串行写入队列)     │  │
│                         └───────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────┘
```

---

## 数据流

```
用户点击执行
    │
    ▼
FunctionPanel.runModuleOnActive(mod)
    │  IPC invoke: task:runScript
    ▼
main.ts → taskRunner.run(script)
    │
    ▼
TaskRunner.run()
  └─ 创建 ExecutionScope(executionId)
  └─ 遍历 steps → _runStep()
       └─ target: single → getInstance(instanceId)
       └─ mod.execute(scope, params)
            └─ BaseModule.run(params)
                 └─ inst.waitForActivePage()
                 └─ page.navigate(url) / page.eval(code)
    │
    ▼
onDone → IPC push: task:executionDone → renderer 清除 running 状态
```

---
