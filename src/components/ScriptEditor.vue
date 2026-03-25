<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { IPC } from '../types/ipc'
import ParamFieldRenderer from './ParamFieldRenderer.vue'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'
import { useConfigStore } from '../stores/configStore'
import type { ModuleDescriptor } from '../types/ipc'
import type { Script, ScriptStep, ScheduleConfig } from '../../electron/tasks/types'

// ── State ─────────────────────────────────────────────────────────────────────

const scripts = ref<Script[]>([])
const modules = ref<ModuleDescriptor[]>([])

// ── List pane resize ──────────────────────────────────────────────────────────
const LIST_MIN = 100
const LIST_MAX = 400
const listWidth = ref(180)

function onListResizerMousedown(e: MouseEvent) {
  e.preventDefault()
  const startX = e.clientX
  const startW = listWidth.value
  function onMove(ev: MouseEvent) {
    listWidth.value = Math.min(LIST_MAX, Math.max(LIST_MIN, startW + (ev.clientX - startX)))
  }
  function onUp() {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
const selected = ref<Script | null>(null)
const instanceStore = useBrowserInstanceStore()
const configStore = useConfigStore()

// 编辑中的脚本（含内联调度配置）
interface EditingScript extends Partial<Script> {
  steps: ScriptStep[]
  // 内联调度
  scheduleEnabled?: boolean
  scheduleType?: 'interval' | 'delay'   // interval=定时循环, delay=延迟一次
  scheduleIntervalMs?: number
  scheduleDelayMs?: number
}

const editing = reactive<{ open: boolean; script: EditingScript }>({
  open: false,
  script: { name: '', steps: [], scheduleEnabled: false, scheduleType: 'interval', scheduleIntervalMs: 60000, scheduleDelayMs: 5000 },
})

async function load() {
  scripts.value = await window.ipcRenderer.invoke(IPC.TASK_GET_SCRIPTS) as Script[]
  modules.value = await window.ipcRenderer.invoke(IPC.TASK_GET_MODULES) as ModuleDescriptor[]
}

onMounted(load)

// ── 模块分组 ──────────────────────────────────────────────────────────────────

// 只展示 action 类型模块（有按钮的），按 group 分组
const groupedModules = computed(() => {
  const actionMods = modules.value.filter(m => m.moduleType === 'action')
  const groups = new Map<string, ModuleDescriptor[]>()
  for (const m of actionMods) {
    const g = m.group ?? '通用'
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(m)
  }
  return groups
})

// 获取模块的子模块列表（编排模块）
function getSubModules(moduleId: string): ModuleDescriptor[] {
  const mod = modules.value.find(m => m.id === moduleId)
  if (!mod?.calls?.length) return []
  return mod.calls.map(id => modules.value.find(m => m.id === id)).filter(Boolean) as ModuleDescriptor[]
}

function isOrchestration(moduleId: string): boolean {
  return (modules.value.find(m => m.id === moduleId)?.calls?.length ?? 0) > 0
}

// ── 实例列表（从 store 读取） ─────────────────────────────────────────────────

const instances = computed(() => instanceStore.instances)

// ── Script CRUD ───────────────────────────────────────────────────────────────

function newScript() {
  editing.script = {
    name: '', description: '', steps: [],
    scheduleEnabled: false, scheduleType: 'interval',
    scheduleIntervalMs: 60000, scheduleDelayMs: 5000,
  }
  editing.open = true
  selected.value = null
}

function editScript(s: Script) {
  editing.script = { ...JSON.parse(JSON.stringify(s)), scheduleEnabled: false, scheduleType: 'interval', scheduleIntervalMs: 60000, scheduleDelayMs: 5000 }
  editing.open = true
  selected.value = s
}

async function saveScript() {
  const now = Date.now()
  const script: Script = {
    id: (editing.script as any).id ?? `script-${now}`,
    name: editing.script.name ?? 'Untitled',
    description: editing.script.description,
    steps: editing.script.steps,
    createdAt: (editing.script as any).createdAt ?? now,
    updatedAt: now,
  }
  await window.ipcRenderer.invoke(IPC.TASK_SAVE_SCRIPT, script)

  // 如果启用了调度，同步保存调度配置
  if (editing.script.scheduleEnabled) {
    const schedConfig: ScheduleConfig = {
      id: `sched-${script.id}`,
      scriptId: script.id,
      name: script.name,
      intervalMs: editing.script.scheduleType === 'interval' ? editing.script.scheduleIntervalMs : undefined,
      enabled: true,
    }
    await window.ipcRenderer.invoke(IPC.TASK_SAVE_SCHEDULE, schedConfig)
  }

  editing.open = false
  await load()
}

async function deleteScript(id: string) {
  await window.ipcRenderer.invoke(IPC.TASK_DELETE_SCRIPT, id)
  if (selected.value?.id === id) selected.value = null
  await load()
}

async function runScript(s: Script) {
  await window.ipcRenderer.invoke(IPC.TASK_RUN_SCRIPT, s)
}

// ── Step editing ──────────────────────────────────────────────────────────────

function addStep() {
  const firstMod = modules.value.find(m => m.moduleType === 'action')
  editing.script.steps.push({
    id: `step-${Date.now()}`,
    moduleId: firstMod?.id ?? '',
    params: {},
    target: { type: 'all' },
    continueOnError: false,
  })
}

function removeStep(idx: number) {
  editing.script.steps.splice(idx, 1)
}

function onModuleChange(step: ScriptStep, moduleId: string) {
  step.moduleId = moduleId
  step.params = {}
  const mod = modules.value.find(m => m.id === moduleId)
  if (mod) {
    for (const p of (mod.params as any[])) {
      if (p.default !== undefined) step.params[p.key] = p.default
    }
  }
}

function getModuleParams(moduleId: string) {
  return (modules.value.find(m => m.id === moduleId)?.params as any[]) ?? []
}

// ── 执行目标 ──────────────────────────────────────────────────────────────────

function getTargetType(step: ScriptStep): string {
  return step.target?.type ?? 'all'
}

function setTargetType(step: ScriptStep, type: string) {
  if (type === 'single') {
    step.target = { type: 'single', instanceId: instances.value[0]?.id ?? '' }
  } else if (type === 'random') {
    step.target = { type: 'random', count: 1 }
  } else {
    step.target = { type: type as any }
  }
}

function getTargetInstanceId(step: ScriptStep): string {
  return step.target?.type === 'single' ? step.target.instanceId : ''
}

function setTargetInstance(step: ScriptStep, instanceId: string) {
  step.target = { type: 'single', instanceId }
}

function getRandomCount(step: ScriptStep): number {
  return step.target?.type === 'random' ? step.target.count : 1
}

function setRandomCount(step: ScriptStep, count: number) {
  step.target = { type: 'random', count }
}

function targetLabel(step: ScriptStep): string {
  const t = step.target
  if (!t || t.type === 'all') return '所有实例（并发）'
  if (t.type === 'sequential') return '所有实例（线性）'
  if (t.type === 'global') return '全局'
  if (t.type === 'single') {
    const inst = instances.value.find(i => i.id === t.instanceId)
    return inst ? inst.name : '指定实例'
  }
  if (t.type === 'random') return `随机 ${t.count} 个`
  return t.type
}

// ── 从配置读取默认值 ─────────────────────────────────────────────────────────

function loadFromConfig(step: ScriptStep) {
  const saved = configStore.data[step.moduleId]
  if (!saved) return
  // 合并：配置里有的字段覆盖，没有的保留当前值
  for (const [key, val] of Object.entries(saved)) {
    step.params[key] = val
  }
}

function hasConfig(moduleId: string): boolean {
  const saved = configStore.data[moduleId]
  return !!saved && Object.keys(saved).length > 0
}

// ── 时间格式化 ────────────────────────────────────────────────────────────────

function msToReadable(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60000) return `${ms / 1000}秒`
  if (ms < 3600000) return `${(ms / 60000).toFixed(1)}分钟`
  return `${(ms / 3600000).toFixed(1)}小时`
}
</script>

<template>
  <div class="script-editor">
    <!-- ── 脚本列表 ── -->
    <div class="list-pane" :style="{ width: listWidth + 'px', minWidth: listWidth + 'px' }">
      <div class="pane-header">
        <span>脚本</span>
        <button class="btn-new" @click="newScript">+ 新建</button>
      </div>
      <div class="script-list">
        <div
          v-for="s in scripts"
          :key="s.id"
          :class="['script-item', { active: selected?.id === s.id }]"
          @click="selected = s"
        >
          <span class="script-name">{{ s.name }}</span>
          <div class="script-actions">
            <button class="icon-btn" title="运行" @click.stop="runScript(s)">▶</button>
            <button class="icon-btn" title="编辑" @click.stop="editScript(s)">✎</button>
            <button class="icon-btn danger" title="删除" @click.stop="deleteScript(s.id)">✕</button>
          </div>
        </div>
        <div v-if="scripts.length === 0" class="empty-hint">暂无脚本</div>
      </div>
    </div>

    <!-- ── 列表/详情分隔条 ── -->
    <div class="pane-resizer" @mousedown="onListResizerMousedown" />

    <!-- ── 预览面板 ── -->
    <div v-if="selected && !editing.open" class="detail-pane">
      <div class="pane-header">
        <span>{{ selected.name }}</span>
        <div class="header-actions">
          <button class="btn-run" @click="runScript(selected)">▶ 运行</button>
          <button class="btn-edit" @click="editScript(selected)">编辑</button>
        </div>
      </div>
      <div class="step-list">
        <div v-for="(step, i) in selected.steps" :key="step.id" class="step-preview">
          <span class="step-num">{{ i + 1 }}</span>
          <span class="step-module">{{ modules.find(m => m.id === step.moduleId)?.name ?? step.moduleId }}</span>
          <span class="step-target">{{ targetLabel(step) }}</span>
        </div>
        <div v-if="selected.steps.length === 0" class="empty-hint">无步骤</div>
      </div>
    </div>

    <!-- ── 编辑面板 ── -->
    <div v-if="editing.open" class="edit-pane">
      <div class="pane-header">
        <span>{{ (editing.script as any).id ? '编辑脚本' : '新建脚本' }}</span>
        <button class="btn-cancel" @click="editing.open = false">取消</button>
      </div>

      <div class="edit-body">
        <!-- 基本信息 -->
        <div class="section-title">基本信息</div>
        <div class="field-row">
          <label>脚本名称</label>
          <input v-model="editing.script.name" class="text-input" placeholder="脚本名称" />
        </div>
        <div class="field-row">
          <label>描述</label>
          <input v-model="editing.script.description" class="text-input" placeholder="可选描述" />
        </div>

        <!-- 执行计划 -->
        <div class="section-title">执行计划</div>
        <div class="field-row toggle-row">
          <label>启用定时执行</label>
          <input v-model="editing.script.scheduleEnabled" type="checkbox" />
        </div>
        <template v-if="editing.script.scheduleEnabled">
          <div class="field-row">
            <label>计划类型</label>
            <select v-model="editing.script.scheduleType" class="text-input">
              <option value="interval">定时循环（每隔 N 毫秒执行一次）</option>
              <option value="delay">延迟执行（N 毫秒后执行一次）</option>
            </select>
          </div>
          <div v-if="editing.script.scheduleType === 'interval'" class="field-row">
            <label>间隔时间（毫秒）— {{ msToReadable(editing.script.scheduleIntervalMs ?? 60000) }}</label>
            <input v-model.number="editing.script.scheduleIntervalMs" type="number" class="text-input" min="1000" step="1000" />
          </div>
          <div v-else class="field-row">
            <label>延迟时间（毫秒）— {{ msToReadable(editing.script.scheduleDelayMs ?? 5000) }}</label>
            <input v-model.number="editing.script.scheduleDelayMs" type="number" class="text-input" min="0" step="500" />
          </div>
        </template>

        <!-- 步骤 -->
        <div class="steps-header">
          <span class="section-title" style="margin:0">步骤 ({{ editing.script.steps.length }})</span>
          <button class="btn-add-step" @click="addStep">+ 添加步骤</button>
        </div>

        <div v-for="(step, idx) in editing.script.steps" :key="step.id" class="step-card">
          <div class="step-card-header">
            <span class="step-num">步骤 {{ idx + 1 }}</span>
            <button class="icon-btn danger" @click="removeStep(idx)">✕</button>
          </div>

          <!-- 模块选择（分组 + 编排子模块展示） -->
          <div class="field-row">
            <label>模块</label>
            <select class="text-input" :value="step.moduleId" @change="onModuleChange(step, ($event.target as HTMLSelectElement).value)">
              <template v-for="[group, mods] in groupedModules" :key="group">
                <optgroup :label="group">
                  <option v-for="m in mods" :key="m.id" :value="m.id">
                    {{ m.name }}{{ m.calls?.length ? ' ⚙' : '' }}
                  </option>
                </optgroup>
              </template>
            </select>
          </div>

          <!-- 编排模块：显示子模块列表 -->
          <div v-if="isOrchestration(step.moduleId)" class="sub-modules">
            <div class="sub-modules-label">包含子模块：</div>
            <div v-for="sub in getSubModules(step.moduleId)" :key="sub.id" class="sub-module-tag">
              {{ sub.name }}
            </div>
          </div>

          <!-- 执行目标 -->
          <div class="field-row">
            <label>执行目标</label>
            <select class="text-input" :value="getTargetType(step)" @change="setTargetType(step, ($event.target as HTMLSelectElement).value)">
              <option value="all">所有实例（并发）</option>
              <option value="sequential">所有实例（线性逐个）</option>
              <option value="global">全局（不绑定实例）</option>
              <option value="single">指定实例</option>
              <option value="random">随机实例</option>
            </select>
          </div>

          <!-- 指定实例：下拉选择具体实例 -->
          <div v-if="getTargetType(step) === 'single'" class="field-row">
            <label>选择实例</label>
            <select class="text-input" :value="getTargetInstanceId(step)" @change="setTargetInstance(step, ($event.target as HTMLSelectElement).value)">
              <option v-if="instances.length === 0" value="" disabled>暂无实例</option>
              <option v-for="inst in instances" :key="inst.id" :value="inst.id">
                {{ inst.name }}
              </option>
            </select>
          </div>

          <!-- 随机实例：数量 -->
          <div v-if="getTargetType(step) === 'random'" class="field-row">
            <label>随机数量</label>
            <input
              type="number"
              class="text-input"
              :value="getRandomCount(step)"
              min="1"
              :max="instances.length || 1"
              @change="setRandomCount(step, +($event.target as HTMLInputElement).value)"
            />
          </div>

          <div class="field-row toggle-row">
            <label>出错时继续</label>
            <input v-model="step.continueOnError" type="checkbox" />
          </div>

          <!-- 模块参数 -->
          <div v-if="getModuleParams(step.moduleId).length > 0" class="step-params">
            <div class="params-header">
              <span class="params-label">参数</span>
              <button
                v-if="hasConfig(step.moduleId)"
                class="btn-load-config"
                title="从配置 Tab 读取已保存的配置作为默认值"
                @click="loadFromConfig(step)"
              >↓ 读取配置</button>
            </div>
            <ParamFieldRenderer
              v-for="p in getModuleParams(step.moduleId)"
              :key="p.key"
              :param="p"
              :model-value="step.params[p.key]"
              @update:model-value="step.params[p.key] = $event"
            />
          </div>
        </div>

        <div v-if="editing.script.steps.length === 0" class="empty-hint">点击「添加步骤」开始构建脚本</div>
      </div>

      <div class="edit-footer">
        <button class="btn-save" @click="saveScript">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.script-editor {
  display: flex;
  height: 100%;
  font-size: 13px;
  color: #ddd;
}

/* ── 列表面板 ── */
.list-pane {
  border-right: none;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  overflow: hidden;
}

.pane-resizer {
  width: 4px;
  flex-shrink: 0;
  cursor: col-resize;
  background: #2a2a2a;
  transition: background 0.15s;
}
.pane-resizer:hover,
.pane-resizer:active {
  background: var(--accent);
}
.script-list { flex: 1; overflow-y: auto; }
.script-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 10px;
  cursor: pointer;
  border-bottom: 1px solid #1e1e1e;
}
.script-item:hover { background: #1e1e1e; }
.script-item.active { background: #1a2a3a; }
.script-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.script-actions { display: flex; gap: 2px; opacity: 0; transition: opacity 0.15s; }
.script-item:hover .script-actions { opacity: 1; }

/* ── 通用面板 ── */
.detail-pane, .edit-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}
.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  border-bottom: 1px solid #2a2a2a;
  font-size: 12px;
  color: #aaa;
  flex-shrink: 0;
}
.header-actions { display: flex; gap: 6px; }

/* ── 编辑区 ── */
.edit-body { flex: 1; overflow-y: auto; padding: 10px; }
.edit-footer { padding: 8px 10px; border-top: 1px solid #2a2a2a; display: flex; justify-content: flex-end; flex-shrink: 0; }

.section-title {
  font-size: 11px;
  color: #666;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin: 12px 0 6px;
}
.section-title:first-child { margin-top: 0; }

.steps-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 12px 0 6px;
}

/* ── 步骤卡片 ── */
.step-card {
  background: #161616;
  border: 1px solid #2a2a2a;
  border-radius: 6px;
  padding: 10px;
  margin-bottom: 8px;
}
.step-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.step-params { margin-top: 8px; padding-top: 8px; border-top: 1px solid #222; }

.params-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.params-label { font-size: 11px; color: #555; }
.btn-load-config {
  padding: 2px 8px;
  background: #1a2a3a;
  border: 1px solid #2a4a6a;
  border-radius: 3px;
  color: #7af;
  cursor: pointer;
  font-size: 11px;
}
.btn-load-config:hover { background: #1e3a5a; }

/* 编排子模块标签 */
.sub-modules {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
  align-items: center;
}
.sub-modules-label { font-size: 11px; color: #666; margin-right: 2px; }
.sub-module-tag {
  font-size: 11px;
  background: #1a2a1a;
  border: 1px solid #2a4a2a;
  color: #8f8;
  border-radius: 3px;
  padding: 1px 6px;
}

/* ── 预览 ── */
.step-list { padding: 8px; overflow-y: auto; flex: 1; }
.step-preview {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 5px 0;
  border-bottom: 1px solid #1e1e1e;
  font-size: 12px;
}
.step-module { flex: 1; color: #ccc; }
.step-target { color: #666; font-size: 11px; white-space: nowrap; }

/* ── 通用元素 ── */
.field-row { display: flex; flex-direction: column; gap: 3px; margin-bottom: 8px; }
.field-row label { font-size: 11px; color: #777; }
.toggle-row { flex-direction: row; align-items: center; gap: 8px; }
.step-num { font-size: 11px; color: #555; }
.empty-hint { color: #444; font-size: 12px; text-align: center; padding: 20px; }

.text-input {
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 4px;
  color: #ddd;
  padding: 5px 8px;
  font-size: 12px;
  width: 100%;
  box-sizing: border-box;
}
.text-input:focus { outline: none; border-color: var(--accent); }

.icon-btn {
  background: none;
  border: none;
  color: #666;
  cursor: pointer;
  padding: 2px 5px;
  font-size: 12px;
  border-radius: 3px;
}
.icon-btn:hover { background: #2a2a2a; color: #ddd; }
.icon-btn.danger:hover { color: #f88; }

.btn-new, .btn-add-step {
  padding: 3px 8px;
  background: #1a3a1a;
  border: 1px solid #2a5a2a;
  border-radius: 4px;
  color: #8f8;
  cursor: pointer;
  font-size: 12px;
}
.btn-edit {
  padding: 3px 8px;
  background: #1a2a3a;
  border: 1px solid #2a4a6a;
  border-radius: 4px;
  color: #7af;
  cursor: pointer;
  font-size: 12px;
}
.btn-run {
  padding: 3px 8px;
  background: #1a3a1a;
  border: 1px solid #2a5a2a;
  border-radius: 4px;
  color: #8f8;
  cursor: pointer;
  font-size: 12px;
}
.btn-cancel {
  padding: 3px 8px;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
  color: #aaa;
  cursor: pointer;
  font-size: 12px;
}
.btn-save {
  padding: 5px 16px;
  background: #1a3a6a;
  border: 1px solid #2a5a9a;
  border-radius: 4px;
  color: #7af;
  cursor: pointer;
  font-size: 13px;
}
</style>
