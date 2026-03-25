<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useConfigStore } from '../stores/configStore'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'
import { IPC } from '../types/ipc'
import type { ModuleDescriptor } from '../types/ipc'
import type { LogEntry, ExecutionResult } from '../../electron/tasks/types'

const configStore = useConfigStore()
const instanceStore = useBrowserInstanceStore()

const allModules = ref<ModuleDescriptor[]>([])
const moduleMap = computed(() => new Map(allModules.value.map(m => [m.id, m])))
const actionModules = computed(() => allModules.value.filter(m => m.moduleType === 'action'))
const orchestrators = computed(() => actionModules.value.filter(m => m.calls && m.calls.length > 0))

const orchestratedIds = computed(() => {
  const ids = new Set<string>()
  for (const o of orchestrators.value) o.calls?.forEach(id => ids.add(id))
  return ids
})

const plainModules = computed(() =>
  actionModules.value.filter(m =>
    (!m.calls || m.calls.length === 0) && !orchestratedIds.value.has(m.id)
  )
)

const groupedPlain = computed(() => {
  const groups = new Map<string, ModuleDescriptor[]>()
  for (const m of plainModules.value) {
    const g: string = (m as any).group ?? '通用'
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(m)
  }
  return groups
})

async function loadModules() {
  try { allModules.value = await window.ipcRenderer.invoke(IPC.TASK_GET_MODULES) as ModuleDescriptor[] } catch {}
}

// runKey → 是否正在运行
const running = ref(new Set<string>())
// executionId → runKey
const execMap = new Map<string, string>()
// scriptId → runKey（invoke 返回前预注册，防止 done 事件先到）
const pendingScripts = new Map<string, string>()

const hasRunning = computed(() => running.value.size > 0)

async function stopAll() {
  await window.ipcRenderer.invoke(IPC.TASK_STOP_ALL)
  running.value = new Set()
  execMap.clear()
  pendingScripts.clear()
}

function runKey(moduleId: string, suffix: string) {
  return `${moduleId}:${suffix}`
}

function isRunning(moduleId: string, instanceId?: string): boolean {
  if (instanceId) return running.value.has(runKey(moduleId, instanceId))
  for (const k of running.value) {
    if (k.startsWith(`${moduleId}:`)) return true
  }
  return false
}

function buildParams(mod: ModuleDescriptor): Record<string, unknown> {
  const params: Record<string, unknown> = {}
  for (const p of (mod.params as any[])) {
    const stored = configStore.getValue(mod.id, p.key)
    const val = stored !== undefined ? stored : (p.default ?? null)
    // 脱 Vue Proxy，避免 IPC 序列化失败
    params[p.key] = JSON.parse(JSON.stringify(val === null || val === undefined ? null : val))
  }
  return params
}

function _launch(key: string, scriptId: string, script: object) {
  running.value = new Set(running.value).add(key)
  pendingScripts.set(scriptId, key)

  window.ipcRenderer.invoke(IPC.TASK_RUN_SCRIPT, script)
    .then((result) => {
      const r = result as ExecutionResult
      execMap.set(r.executionId, key)
      pendingScripts.delete(scriptId)
    })
    .catch(() => {
      pendingScripts.delete(scriptId)
      const next = new Set(running.value)
      next.delete(key)
      running.value = next
    })
}

/** 子模块：在当前选中实例上执行（target: single） */
function runModuleOnActive(mod: ModuleDescriptor) {
  const instanceId = instanceStore.activeInstanceId
  if (!instanceId) return
  const key = runKey(mod.id, instanceId)
  if (running.value.has(key)) return
  const scriptId = `adhoc-${Date.now()}-${Math.random().toString(36).slice(2)}`
  _launch(key, scriptId, {
    id: scriptId,
    name: mod.name,
    steps: [{ id: 'step-1', moduleId: mod.id, params: buildParams(mod), target: { type: 'single', instanceId } }],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
}

/** 编排模块主按钮：global target，模块自己管理所有实例 */
function runModuleOnAll(mod: ModuleDescriptor) {
  const key = runKey(mod.id, '__global__')
  if (running.value.has(key)) return
  const scriptId = `adhoc-${Date.now()}-${Math.random().toString(36).slice(2)}`
  _launch(key, scriptId, {
    id: scriptId,
    name: mod.name,
    steps: [{ id: 'step-1', moduleId: mod.id, params: buildParams(mod), target: { type: 'global' } }],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
}

const cardExpanded = ref<Record<string, boolean>>({})
function toggleCard(id: string) { cardExpanded.value[id] = !(cardExpanded.value[id] ?? true) }
function isExpanded(id: string) { return cardExpanded.value[id] ?? true }

const logs = ref<LogEntry[]>([])
const lastResult = ref<ExecutionResult | null>(null)
const showLog = ref(false)
const autoScroll = ref(true)
const logListRef = ref<HTMLElement | null>(null)

// 进度追踪：从日志里解析 processedCount / totalCount
interface ProgressInfo { processed: number; total: number; label: string }
const progressMap = ref<Record<string, ProgressInfo>>({})  // key = moduleId

function _parseProgress(entry: LogEntry) {
  // 匹配 "共驳单 N 条" 或 "第 X/Y 批完成：成功 N"
  const doneMatch = entry.message.match(/共驳单\s*(\d+)\s*条/)
  const batchMatch = entry.message.match(/第\s*(\d+)\/(\d+)\s*批.*成功\s*(\d+)/)
  const totalMatch = entry.message.match(/共\s*(\d+)\s*条.*分\s*(\d+)\s*批/)

  if (doneMatch) {
    const moduleId = 'doudian.processRejectBatch'
    const p = progressMap.value[moduleId] ?? { processed: 0, total: 0, label: '' }
    p.processed = Number(doneMatch[1])
    progressMap.value = { ...progressMap.value, [moduleId]: p }
  }
  if (batchMatch) {
    const moduleId = 'doudian.processRejectBatch'
    const p = progressMap.value[moduleId] ?? { processed: 0, total: 0, label: '' }
    p.label = `第 ${batchMatch[1]}/${batchMatch[2]} 批`
    progressMap.value = { ...progressMap.value, [moduleId]: p }
  }
  if (totalMatch) {
    const moduleId = 'doudian.processRejectBatch'
    const p = progressMap.value[moduleId] ?? { processed: 0, total: 0, label: '' }
    p.total = Number(totalMatch[1])
    progressMap.value = { ...progressMap.value, [moduleId]: p }
  }
}

function onLogEntry(_e: unknown, ...args: unknown[]) {
  const entry = args[0] as LogEntry
  logs.value.push(entry)
  if (logs.value.length > 200) logs.value.shift()
  showLog.value = true
  _parseProgress(entry)
  if (autoScroll.value) {
    nextTick(() => {
      if (logListRef.value) logListRef.value.scrollTop = logListRef.value.scrollHeight
    })
  }
}

function onLogBatch(_e: unknown, ...args: unknown[]) {
  const batch = args[0] as LogEntry[]
  for (const entry of batch) {
    logs.value.push(entry)
    _parseProgress(entry)
  }
  if (logs.value.length > 500) logs.value = logs.value.slice(-500)
  showLog.value = true
  if (autoScroll.value) {
    nextTick(() => {
      if (logListRef.value) logListRef.value.scrollTop = logListRef.value.scrollHeight
    })
  }
}

function onExecutionDone(_e: unknown, ...args: unknown[]) {
  const result = args[0] as ExecutionResult
  lastResult.value = result

  let key = execMap.get(result.executionId)
  if (key) {
    execMap.delete(result.executionId)
  } else {
    key = pendingScripts.get(result.scriptId)
    if (key) pendingScripts.delete(result.scriptId)
  }

  if (key) {
    const next = new Set(running.value)
    next.delete(key)
    running.value = next
    // 任务完成后延迟清除进度条
    setTimeout(() => { progressMap.value = {} }, 3000)
  }
}

onMounted(() => {
  loadModules()
  window.ipcRenderer.on(IPC.TASK_LOG_ENTRY, onLogEntry)
  window.ipcRenderer.on(IPC.TASK_LOG_BATCH, onLogBatch)
  window.ipcRenderer.on(IPC.TASK_EXECUTION_DONE, onExecutionDone)
})
onUnmounted(() => {
  window.ipcRenderer.off(IPC.TASK_LOG_ENTRY, onLogEntry)
  window.ipcRenderer.off(IPC.TASK_LOG_BATCH, onLogBatch)
  window.ipcRenderer.off(IPC.TASK_EXECUTION_DONE, onExecutionDone)
})
</script>

<template>
  <div class="function-panel">
    <div class="panel-body">
      <div v-if="actionModules.length === 0" class="empty-hint">暂无功能模块</div>

      <!-- 全局终止按钮 -->
      <div v-if="hasRunning" class="stop-bar">
        <button class="stop-all-btn" @click="stopAll">
          <span>⏹</span>
          <span>终止所有任务</span>
        </button>
      </div>

      <!-- 编排卡片区 -->
      <div v-if="orchestrators.length > 0" class="section">
        <div class="section-label">编排</div>
        <div v-for="mod in orchestrators" :key="mod.id" class="card">
          <div class="card-head" :class="{ 'has-body': isExpanded(mod.id) }">
            <button
              class="card-run-btn"
              :class="{ running: isRunning(mod.id) }"
              @click="runModuleOnAll(mod)"
            >
              <span class="card-run-icon">{{ isRunning(mod.id) ? '⏳' : '▶' }}</span>
              <span class="card-run-label">{{ mod.buttonLabel ?? mod.name }}</span>
            </button>
            <button class="card-expand-btn" @click="toggleCard(mod.id)">
              <span class="expand-arrow" :class="{ expanded: isExpanded(mod.id) }" />
            </button>
          </div>
          <div v-if="isExpanded(mod.id)" class="card-body">
            <!-- 进度条：有进度数据时显示 -->
            <div v-if="progressMap[mod.id]" class="progress-bar-wrap">
              <div class="progress-info">
                <span>{{ progressMap[mod.id].label || '处理中...' }}</span>
                <span>{{ progressMap[mod.id].processed }}{{ progressMap[mod.id].total > 0 ? ` / ${progressMap[mod.id].total}` : '' }} 条</span>
              </div>
              <div class="progress-track">
                <div
                  class="progress-fill"
                  :style="{
                    width: progressMap[mod.id].total > 0
                      ? `${Math.min(100, progressMap[mod.id].processed / progressMap[mod.id].total * 100)}%`
                      : '100%'
                  }"
                />
              </div>
            </div>
            <div v-for="(subId, idx) in mod.calls" :key="subId" class="sub-row">
              <span class="sub-step">{{ idx + 1 }}</span>
              <span class="sub-name">{{ moduleMap.get(subId)?.name ?? subId }}</span>
              <button
                class="run-btn"
                :class="{ running: isRunning(subId, instanceStore.activeInstanceId ?? '') }"
                :disabled="!instanceStore.activeInstanceId || !moduleMap.get(subId)"
                @click.stop="moduleMap.get(subId) && runModuleOnActive(moduleMap.get(subId)!)"
              >{{ isRunning(subId, instanceStore.activeInstanceId ?? '') ? '⏳' : '▷' }}</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 普通模块区 -->
      <template v-for="[group, mods] in groupedPlain" :key="group">
        <div class="section">
          <div class="section-label">{{ group }}</div>
          <div v-for="mod in mods" :key="mod.id" class="plain-row">
            <span class="plain-name">{{ mod.buttonLabel ?? mod.name }}</span>
            <button
              class="run-btn"
              :class="{ running: isRunning(mod.id, instanceStore.activeInstanceId ?? '') }"
              :disabled="!instanceStore.activeInstanceId"
              @click.stop="runModuleOnActive(mod)"
            >{{ isRunning(mod.id, instanceStore.activeInstanceId ?? '') ? '⏳' : '▷' }}</button>
          </div>
        </div>
      </template>
    </div>

    <!-- 执行日志 -->
    <div v-if="logs.length > 0" class="log-section">
      <div class="log-header" @click="showLog = !showLog">
        <span>执行日志 ({{ logs.length }})</span>
        <div class="log-header-right">
          <label class="auto-scroll-toggle" @click.stop>
            <input type="checkbox" v-model="autoScroll" />
            <span>自动滚动</span>
          </label>
          <span class="log-chevron">{{ showLog ? '▼' : '▶' }}</span>
        </div>
      </div>
      <div v-if="showLog" class="log-list" ref="logListRef">
        <div v-for="(log, i) in logs.slice(-50)" :key="i" :class="['log-entry', `log-${log.level}`]">
          <span class="log-time">{{ new Date(log.time).toLocaleTimeString() }}</span>
          <span v-if="log.instanceId" class="log-inst">[{{ log.instanceId.slice(0, 6) }}]</span>
          {{ log.message }}
        </div>
      </div>
      <div v-if="lastResult" :class="['result-badge', lastResult.success ? 'ok' : 'fail']">
        {{ lastResult.success ? '✓ 执行成功' : '✗ 执行失败' }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.function-panel { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.panel-body { flex: 1; overflow-y: auto; padding: 6px 0 8px; display: flex; flex-direction: column; gap: 2px; }
.empty-hint { color: #444; font-size: 12px; padding: 20px 8px; text-align: center; }

.section { display: flex; flex-direction: column; gap: 1px; padding-bottom: 6px; }
.section-label {
  font-size: 10px; font-weight: 600; text-transform: uppercase;
  letter-spacing: 0.06em; color: #444; padding: 4px 10px 3px;
}

.card {
  margin: 0 6px 2px;
  border: 1px solid #252525;
  border-radius: 6px;
  overflow: hidden;
  background: #141414;
}
.card-head { display: flex; align-items: stretch; }
.card-head.has-body { border-bottom: 1px solid #1e1e1e; }

.card-run-btn {
  flex: 1; display: flex; align-items: center; gap: 8px;
  padding: 9px 10px; background: transparent; border: none;
  cursor: pointer; text-align: left; min-width: 0; transition: background 0.12s;
}
.card-run-btn:hover { background: #1a2535; }
.card-run-btn.running { background: #141200; cursor: default; }
.card-run-icon { font-size: 11px; color: #4a9eff; flex-shrink: 0; width: 14px; text-align: center; }
.card-run-btn.running .card-run-icon { color: #fa0; }
.card-run-label { font-size: 13px; color: #ccc; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card-run-btn:hover .card-run-label { color: #fff; }

.card-expand-btn {
  width: 30px; flex-shrink: 0; background: transparent;
  border: none; border-left: 1px solid #1e1e1e;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: background 0.12s;
}
.card-expand-btn:hover { background: #1e1e1e; }
.expand-arrow {
  width: 7px; height: 7px;
  border-right: 1.5px solid #444; border-bottom: 1.5px solid #444;
  transform: rotate(45deg); transition: transform 0.15s; margin-top: -3px;
}
.expand-arrow.expanded { transform: rotate(-135deg); margin-top: 3px; }

.card-body { display: flex; flex-direction: column; }

.progress-bar-wrap {
  padding: 6px 10px 4px;
  border-bottom: 1px solid #181818;
}
.progress-info {
  display: flex; justify-content: space-between;
  font-size: 10px; color: #555; margin-bottom: 4px;
}
.progress-track {
  height: 3px; background: #1e1e1e; border-radius: 2px; overflow: hidden;
}
.progress-fill {
  height: 100%; background: #4a9eff;
  border-radius: 2px; transition: width 0.3s ease;
}
.sub-row {
  display: flex; align-items: center; gap: 8px;
  padding: 5px 8px 5px 12px;
  border-bottom: 1px solid #181818; transition: background 0.1s;
}
.sub-row:last-child { border-bottom: none; }
.sub-row:hover { background: #181818; }
.sub-step { font-size: 10px; color: #383838; width: 14px; flex-shrink: 0; text-align: center; }
.sub-name { flex: 1; font-size: 12px; color: #666; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.run-btn {
  width: 26px; height: 22px; flex-shrink: 0;
  background: #1e1e1e; border: 1px solid #2a2a2a;
  border-radius: 4px; color: #555; cursor: pointer; font-size: 11px;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.1s, color 0.1s, border-color 0.1s;
}
.run-btn:hover:not(:disabled) { background: #1a2535; color: #4a9eff; border-color: #253545; }
.run-btn:disabled { opacity: 0.25; cursor: default; }
.run-btn.running { color: #fa0; border-color: #2a2000; background: #141000; cursor: default; }

.plain-row {
  display: flex; align-items: center; gap: 8px;
  min-height: 30px; padding: 4px 10px;
  transition: background 0.1s; user-select: none;
}
.plain-row:hover { background: #181818; }
.plain-name { flex: 1; font-size: 13px; color: #999; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.log-section { flex-shrink: 0; border-top: 1px solid #222; background: #0e0e0e; }
.log-header {
  display: flex; justify-content: space-between; align-items: center;
  padding: 5px 8px; font-size: 11px; color: #444;
  cursor: pointer; user-select: none; transition: color 0.1s;
}
.log-header:hover { color: #888; }
.log-header-right { display: flex; align-items: center; gap: 8px; }
.auto-scroll-toggle {
  display: flex; align-items: center; gap: 4px;
  font-size: 10px; color: #555; cursor: pointer;
}
.auto-scroll-toggle input { cursor: pointer; accent-color: #4a9eff; }
.auto-scroll-toggle:hover { color: #888; }
.log-chevron { font-size: 9px; }
.log-list { max-height: 140px; overflow-y: auto; padding: 2px 0; }
.log-entry { font-size: 11px; font-family: 'Consolas', 'Menlo', monospace; padding: 2px 8px; line-height: 1.5; }
.log-info  { color: #666; }
.log-warn  { color: #fa0; }
.log-error { color: #f66; }
.log-time  { color: #333; margin-right: 5px; }
.log-inst  { color: #4a9eff; margin-right: 4px; }
.result-badge { padding: 4px 8px; font-size: 11px; text-align: center; border-top: 1px solid #222; }
.result-badge.ok   { background: #0a180a; color: #6dbf6d; }
.result-badge.fail { background: #180a0a; color: #f88; }

.stop-bar { padding: 4px 6px 2px; }
.stop-all-btn {
  width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;
  padding: 7px 10px; border-radius: 5px; border: 1px solid #4a1010;
  background: #1a0808; color: #f66; font-size: 12px; font-weight: 600;
  cursor: pointer; transition: background 0.12s, border-color 0.12s;
}
.stop-all-btn:hover { background: #2a0e0e; border-color: #7a1a1a; color: #ff8080; }
</style>
