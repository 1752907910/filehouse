<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { IPC } from '../types/ipc'

interface PageSnapshot { id: string; title: string; url: string }
interface ContextSnapshot {
  instanceId: string; name: string; cacheDir: string
  activePageId: string | null; pages: PageSnapshot[]
}
interface ManagerSnapshot { activeInstanceId: string | null; contexts: ContextSnapshot[] }
interface LogEntry {
  id: number; time: string; level: number; message: string
  instanceId?: string; pageId?: string; sourceId?: string; line?: number
}

const snapshot = ref<ManagerSnapshot>({ activeInstanceId: null, contexts: [] })
const selectedInstanceId = ref<string | null>(null)
const jsCode = ref('')
const jsResult = ref('')
const logContainer = ref<HTMLElement | null>(null)
const activeTab = ref<'logs' | 'context'>('logs')
let logIdCounter = 0
const instanceLogs = ref<Record<string, LogEntry[]>>({})
const globalLogs = ref<LogEntry[]>([])

const selectedContext = computed(() =>
  snapshot.value.contexts.find(c => c.instanceId === selectedInstanceId.value) ?? null
)
const currentLogs = computed(() =>
  selectedInstanceId.value ? (instanceLogs.value[selectedInstanceId.value] ?? []) : globalLogs.value
)

function levelLabel(l: number) { return l === 2 ? 'WARN' : l === 3 ? 'ERR' : 'LOG' }
function levelClass(l: number) { return l === 2 ? 'warn' : l === 3 ? 'error' : 'log' }

function addLog(entry: Omit<LogEntry, 'id' | 'time'>) {
  const full: LogEntry = { ...entry, id: ++logIdCounter, time: new Date().toLocaleTimeString() }
  if (entry.instanceId) {
    if (!instanceLogs.value[entry.instanceId]) instanceLogs.value[entry.instanceId] = []
    instanceLogs.value[entry.instanceId].push(full)
  } else {
    globalLogs.value.push(full)
  }
  nextTick(() => { if (logContainer.value) logContainer.value.scrollTop = logContainer.value.scrollHeight })
}

function clearLogs() {
  if (selectedInstanceId.value) instanceLogs.value[selectedInstanceId.value] = []
  else globalLogs.value = []
}

function applySnapshot(snap: ManagerSnapshot) {
  snapshot.value = snap
  if (!selectedInstanceId.value && snap.contexts.length > 0)
    selectedInstanceId.value = snap.contexts[0].instanceId
  for (const ctx of snap.contexts)
    if (!instanceLogs.value[ctx.instanceId]) instanceLogs.value[ctx.instanceId] = []
}

async function openDevTools() {
  const ctx = selectedContext.value
  if (!ctx) return
  const pageId = ctx.activePageId ?? ctx.pages[0]?.id
  if (pageId) await window.ipcRenderer.invoke(IPC.DEBUG_OPEN_DEVTOOLS, ctx.instanceId, pageId)
}

async function openMainDevTools() {
  await window.ipcRenderer.invoke(IPC.DEBUG_OPEN_MAIN_DEVTOOLS)
}

async function executeJs() {
  const ctx = selectedContext.value
  if (!ctx) { jsResult.value = '错误: 未选择实例'; return }
  const pageId = ctx.activePageId ?? ctx.pages[0]?.id
  if (!pageId) { jsResult.value = '错误: 没有活跃页面'; return }
  try {
    const result = await window.ipcRenderer.invoke(IPC.BROWSER_EXECUTE_JS, ctx.instanceId, pageId, jsCode.value)
    jsResult.value = JSON.stringify(result, null, 2)
  } catch (e) { jsResult.value = `错误: ${e}` }
}

async function quickRun(code: string) { jsCode.value = code; await executeJs() }

let removeListeners: (() => void)[] = []

onMounted(async () => {
  const snap = await window.ipcRenderer.invoke(IPC.DEBUG_GET_SNAPSHOT) as ManagerSnapshot | null
  if (snap) applySnapshot(snap)

  const onState = (_e: unknown, ...args: unknown[]) => applySnapshot(args[0] as ManagerSnapshot)
  window.ipcRenderer.on(IPC.CONTEXT_STATE_CHANGED, onState)
  removeListeners.push(() => window.ipcRenderer.off(IPC.CONTEXT_STATE_CHANGED, onState))

  const onLog = (_e: unknown, ...args: unknown[]) => addLog(args[0] as Omit<LogEntry, 'id' | 'time'>)
  window.ipcRenderer.on(IPC.DEBUG_CONSOLE_LOG, onLog)
  removeListeners.push(() => window.ipcRenderer.off(IPC.DEBUG_CONSOLE_LOG, onLog))
})

onUnmounted(() => { removeListeners.forEach(fn => fn()); removeListeners = [] })
</script>

<template>
  <div class="debug-panel">
    <!-- Left: instance list -->
    <div class="instance-list">
      <div class="panel-label">实例</div>
      <div
        v-for="ctx in snapshot.contexts"
        :key="ctx.instanceId"
        class="instance-item"
        :class="{ active: ctx.instanceId === selectedInstanceId }"
        @click="selectedInstanceId = ctx.instanceId"
      >
        <span class="inst-name">{{ ctx.name }}</span>
        <span class="inst-pages">{{ ctx.pages.length }}页</span>
      </div>
      <div v-if="snapshot.contexts.length === 0" class="empty-hint">无实例</div>
    </div>

    <!-- Right: main content -->
    <div class="main-content">
      <!-- Header bar -->
      <div class="header-bar">
        <div class="tabs">
          <button :class="['tab', { active: activeTab === 'logs' }]" @click="activeTab = 'logs'">控制台</button>
          <button :class="['tab', { active: activeTab === 'context' }]" @click="activeTab = 'context'">上下文</button>
        </div>
        <div class="header-actions">
          <button class="action-btn main-devtools-btn" @click="openMainDevTools">
            🖥 主窗口 DevTools
          </button>
          <button class="action-btn devtools-btn" @click="openDevTools" :disabled="!selectedContext">
            🔧 DevTools
          </button>
          <button v-if="activeTab === 'logs'" class="action-btn clear-btn" @click="clearLogs">清空</button>
        </div>
      </div>

      <!-- Logs tab -->
      <template v-if="activeTab === 'logs'">
        <div class="log-container" ref="logContainer">
          <div v-if="currentLogs.length === 0" class="empty-hint">暂无日志</div>
          <div
            v-for="entry in currentLogs"
            :key="entry.id"
            class="log-entry"
            :class="levelClass(entry.level)"
          >
            <span class="log-time">{{ entry.time }}</span>
            <span class="log-level">[{{ levelLabel(entry.level) }}]</span>
            <span class="log-msg">{{ entry.message }}</span>
            <span v-if="entry.sourceId" class="log-source">{{ entry.sourceId }}:{{ entry.line }}</span>
          </div>
        </div>

        <!-- JS execution -->
        <div class="js-section">
          <div class="quick-btns">
            <button @click="quickRun('document.title')">标题</button>
            <button @click="quickRun('location.href')">URL</button>
            <button @click="quickRun('document.cookie')">Cookie</button>
            <button @click="quickRun('JSON.stringify(Object.fromEntries(Object.entries(localStorage)))'
)">LocalStorage</button>
          </div>
          <textarea v-model="jsCode" class="js-input" placeholder="输入 JS 代码... (Ctrl+Enter 执行)" rows="4" @keydown.ctrl.enter="executeJs" />
          <button class="exec-btn" @click="executeJs">执行</button>
          <pre v-if="jsResult" class="js-result">{{ jsResult }}</pre>
        </div>
      </template>

      <!-- Context tab -->
      <template v-else>
        <div class="context-view" v-if="selectedContext">
          <div class="ctx-field"><span class="ctx-key">instanceId</span><span class="ctx-val">{{ selectedContext.instanceId }}</span></div>
          <div class="ctx-field"><span class="ctx-key">name</span><span class="ctx-val">{{ selectedContext.name }}</span></div>
          <div class="ctx-field"><span class="ctx-key">cacheDir</span><span class="ctx-val ctx-path">{{ selectedContext.cacheDir }}</span></div>
          <div class="ctx-field"><span class="ctx-key">activePageId</span><span class="ctx-val">{{ selectedContext.activePageId ?? 'null' }}</span></div>
          <div class="ctx-section-label">pages ({{ selectedContext.pages.length }})</div>
          <div v-for="page in selectedContext.pages" :key="page.id" class="page-entry" :class="{ 'page-active': page.id === selectedContext.activePageId }">
            <div class="ctx-field"><span class="ctx-key">id</span><span class="ctx-val">{{ page.id }}</span></div>
            <div class="ctx-field"><span class="ctx-key">title</span><span class="ctx-val">{{ page.title }}</span></div>
            <div class="ctx-field"><span class="ctx-key">url</span><span class="ctx-val ctx-path">{{ page.url || '(空)' }}</span></div>
          </div>
        </div>
        <div v-else class="empty-hint">请选择一个实例</div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.debug-panel {
  display: flex;
  height: 100vh;
  background: #0f0f0f;
  color: #ccc;
  font-family: monospace;
  font-size: 12px;
  overflow: hidden;
}

/* Instance list */
.instance-list {
  width: 140px;
  flex-shrink: 0;
  border-right: 1px solid #222;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 6px 0;
}

.panel-label {
  font-size: 10px;
  color: #555;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  padding: 0 10px 6px;
}

.instance-item {
  padding: 7px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-left: 2px solid transparent;
  transition: background 0.1s;
}

.instance-item:hover { background: #1a1a1a; }
.instance-item.active { background: #1a2a3a; border-left-color: var(--accent, #4a9eff); }

.inst-name { color: #ddd; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.inst-pages { color: #555; font-size: 10px; }

/* Main content */
.main-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

.header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-bottom: 1px solid #222;
  flex-shrink: 0;
}

.tabs { display: flex; gap: 4px; }

.tab {
  padding: 4px 12px;
  background: transparent;
  color: #666;
  border: 1px solid #333;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}

.tab.active { background: #1a2a3a; color: var(--accent, #4a9eff); border-color: var(--accent, #4a9eff); }

.header-actions { display: flex; gap: 6px; }

.action-btn {
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
  border: 1px solid;
}

.devtools-btn { background: #1a2a1a; color: #6dbf6d; border-color: #2d5a2d; }
.devtools-btn:hover:not(:disabled) { background: #243a24; }
.devtools-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.main-devtools-btn { background: #1a1a2a; color: #7ab; border-color: #2a3a5a; }
.main-devtools-btn:hover { background: #222a3a; }

.clear-btn { background: #2a1a1a; color: #a55; border-color: #4a2a2a; }
.clear-btn:hover { background: #3a2020; }

/* Logs */
.log-container {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px;
  min-height: 0;
}

.empty-hint { color: #444; padding: 12px; text-align: center; }

.log-entry {
  display: flex;
  gap: 6px;
  padding: 2px 0;
  line-height: 1.5;
  word-break: break-all;
}

.log-entry.warn { color: #d4a017; }
.log-entry.error { color: #e05555; }
.log-entry.log { color: #aaa; }

.log-time { color: #555; flex-shrink: 0; }
.log-level { flex-shrink: 0; font-weight: bold; }
.log-msg { flex: 1; }
.log-source { color: #555; flex-shrink: 0; font-size: 10px; }

/* JS section */
.js-section {
  border-top: 1px solid #222;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
}

.quick-btns { display: flex; gap: 6px; flex-wrap: wrap; }

.quick-btns button {
  padding: 3px 8px;
  background: #1a2a3a;
  color: #7ab;
  border: 1px solid #2a4a6a;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}

.quick-btns button:hover { background: #243550; }

.js-input {
  width: 100%;
  background: #111;
  color: #ddd;
  border: 1px solid #333;
  border-radius: 4px;
  padding: 6px;
  font-family: monospace;
  font-size: 12px;
  resize: vertical;
  box-sizing: border-box;
}

.exec-btn {
  padding: 5px;
  background: #1a3a1a;
  color: #6dbf6d;
  border: 1px solid #2d5a2d;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}

.exec-btn:hover { background: #244a24; }

.js-result {
  background: #0a0a0a;
  border: 1px solid #222;
  border-radius: 4px;
  padding: 6px;
  color: #8f8;
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 120px;
  overflow-y: auto;
  font-size: 11px;
}

/* Context view */
.context-view {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ctx-field {
  display: flex;
  gap: 8px;
  line-height: 1.6;
}

.ctx-key { color: #7ab; flex-shrink: 0; min-width: 100px; }
.ctx-val { color: #ddd; word-break: break-all; }
.ctx-path { color: #888; font-size: 11px; }

.ctx-section-label {
  color: #555;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin-top: 10px;
  padding-bottom: 4px;
  border-bottom: 1px solid #222;
}

.page-entry {
  padding: 6px 8px;
  border: 1px solid #1e1e1e;
  border-radius: 4px;
  margin-top: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.page-entry.page-active { border-color: #2a4a2a; background: #0f1a0f; }
</style>
