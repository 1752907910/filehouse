<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { IPC } from '../types/ipc'
import ParamFieldRenderer from './ParamFieldRenderer.vue'
import type { ModuleDescriptor } from '../types/ipc'
import type { Script, ScriptStep } from '../../electron/tasks/types'

// ── State ─────────────────────────────────────────────────────────────────────

const scripts = ref<Script[]>([])
const modules = ref<ModuleDescriptor[]>([])
const selected = ref<Script | null>(null)
const editing = reactive<{ open: boolean; script: Partial<Script> & { steps: ScriptStep[] } }>({
  open: false,
  script: { name: '', steps: [] },
})

async function load() {
  scripts.value = await window.ipcRenderer.invoke(IPC.TASK_GET_SCRIPTS) as Script[]
  modules.value = await window.ipcRenderer.invoke(IPC.TASK_GET_MODULES) as ModuleDescriptor[]
}

onMounted(load)

// ── Script CRUD ───────────────────────────────────────────────────────────────

function newScript() {
  editing.script = { name: '', description: '', steps: [] }
  editing.open = true
  selected.value = null
}

function editScript(s: Script) {
  editing.script = JSON.parse(JSON.stringify(s))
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
  editing.script.steps.push({
    id: `step-${Date.now()}`,
    moduleId: modules.value[0]?.id ?? '',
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
      step.params[p.key] = p.default ?? null
    }
  }
}

function getModuleParams(moduleId: string) {
  return (modules.value.find(m => m.id === moduleId)?.params as any[]) ?? []
}

const TARGET_TYPES = [
  { value: 'all', label: '所有实例' },
  { value: 'global', label: '全局（不绑定实例）' },
  { value: 'random', label: '随机实例' },
]
</script>

<template>
  <div class="script-editor">
    <!-- Script list -->
    <div class="list-pane">
      <div class="pane-header">
        <span>脚本列表</span>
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

    <!-- Script detail (read-only preview) -->
    <div v-if="selected && !editing.open" class="detail-pane">
      <div class="pane-header">
        <span>{{ selected.name }}</span>
        <button class="btn-edit" @click="editScript(selected)">编辑</button>
      </div>
      <div class="step-list">
        <div v-for="(step, i) in selected.steps" :key="step.id" class="step-preview">
          <span class="step-num">{{ i + 1 }}</span>
          <span class="step-module">{{ modules.find(m => m.id === step.moduleId)?.name ?? step.moduleId }}</span>
          <span class="step-target">{{ step.target?.type ?? 'global' }}</span>
        </div>
        <div v-if="selected.steps.length === 0" class="empty-hint">无步骤</div>
      </div>
    </div>

    <!-- Edit form -->
    <div v-if="editing.open" class="edit-pane">
      <div class="pane-header">
        <span>{{ editing.script.id ? '编辑脚本' : '新建脚本' }}</span>
        <button class="btn-cancel" @click="editing.open = false">取消</button>
      </div>
      <div class="edit-body">
        <div class="field-row">
          <label>脚本名称</label>
          <input v-model="editing.script.name" class="text-input" placeholder="脚本名称" />
        </div>
        <div class="field-row">
          <label>描述</label>
          <input v-model="editing.script.description" class="text-input" placeholder="可选描述" />
        </div>

        <div class="steps-header">
          <span>步骤 ({{ editing.script.steps.length }})</span>
          <button class="btn-add-step" @click="addStep">+ 添加步骤</button>
        </div>

        <div v-for="(step, idx) in editing.script.steps" :key="step.id" class="step-card">
          <div class="step-card-header">
            <span class="step-num">步骤 {{ idx + 1 }}</span>
            <button class="icon-btn danger" @click="removeStep(idx)">✕</button>
          </div>

          <div class="field-row">
            <label>模块</label>
            <select class="text-input" :value="step.moduleId" @change="onModuleChange(step, ($event.target as HTMLSelectElement).value)">
              <option v-for="m in modules" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
          </div>

          <div class="field-row">
            <label>执行目标</label>
            <select class="text-input" :value="step.target?.type ?? 'all'" @change="step.target = { type: ($event.target as HTMLSelectElement).value as any }">
              <option v-for="t in TARGET_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
          </div>

          <div class="field-row toggle-row">
            <label>出错时继续</label>
            <input v-model="step.continueOnError" type="checkbox" />
          </div>

          <div v-if="getModuleParams(step.moduleId).length > 0" class="step-params">
            <ParamFieldRenderer
              v-for="p in getModuleParams(step.moduleId)"
              :key="p.key"
              :param="p"
              :model-value="step.params[p.key]"
              @update:model-value="step.params[p.key] = $event"
            />
          </div>
        </div>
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
  gap: 0;
  font-size: 13px;
  color: #ddd;
}
.list-pane {
  width: 200px;
  min-width: 160px;
  border-right: 1px solid #2a2a2a;
  display: flex;
  flex-direction: column;
}
.detail-pane, .edit-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  border-bottom: 1px solid #2a2a2a;
  font-size: 12px;
  color: #aaa;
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
.script-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.script-actions { display: flex; gap: 4px; opacity: 0; transition: opacity 0.15s; }
.script-item:hover .script-actions { opacity: 1; }
.icon-btn {
  background: none;
  border: none;
  color: #888;
  cursor: pointer;
  padding: 2px 4px;
  font-size: 12px;
  border-radius: 3px;
}
.icon-btn:hover { background: #2a2a2a; color: #ddd; }
.icon-btn.danger:hover { color: #f88; }
.empty-hint { color: #555; font-size: 12px; text-align: center; padding: 16px; }
.btn-new, .btn-edit, .btn-cancel, .btn-save, .btn-add-step {
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  border: 1px solid #3a3a3a;
}
.btn-new, .btn-add-step { background: #1a3a1a; border-color: #2a5a2a; color: #8f8; }
.btn-edit { background: #1a2a3a; border-color: #2a4a6a; color: #7af; }
.btn-cancel { background: #2a2a2a; color: #aaa; }
.btn-save { background: #1a3a6a; border-color: #2a5a9a; color: #7af; }
.edit-body { flex: 1; overflow-y: auto; padding: 10px; }
.edit-footer { padding: 10px; border-top: 1px solid #2a2a2a; display: flex; justify-content: flex-end; }
.field-row { display: flex; flex-direction: column; gap: 3px; margin-bottom: 8px; }
.field-row label { font-size: 11px; color: #888; }
.toggle-row { flex-direction: row; align-items: center; gap: 8px; }
.text-input {
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
  color: #ddd;
  padding: 5px 8px;
  font-size: 12px;
  width: 100%;
  box-sizing: border-box;
}
.text-input:focus { outline: none; border-color: #4a9eff; }
.steps-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  font-size: 12px;
  color: #aaa;
}
.step-card {
  background: #1a1a1a;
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
.step-num { font-size: 11px; color: #666; }
.step-params { margin-top: 8px; padding-top: 8px; border-top: 1px solid #2a2a2a; }
.step-list { padding: 10px; overflow-y: auto; }
.step-preview {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px solid #1e1e1e;
  font-size: 12px;
}
.step-module { flex: 1; color: #ccc; }
.step-target { color: #666; font-size: 11px; }
</style>
