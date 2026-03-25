<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { IPC } from '../types/ipc'
import type { ScheduleConfig } from '../../electron/tasks/types'
import type { Script } from '../../electron/tasks/types'

const schedules = ref<ScheduleConfig[]>([])
const scripts = ref<Script[]>([])

async function load() {
  schedules.value = await window.ipcRenderer.invoke(IPC.TASK_GET_SCHEDULES) as ScheduleConfig[]
  scripts.value = await window.ipcRenderer.invoke(IPC.TASK_GET_SCRIPTS) as Script[]
}

onMounted(load)

function scriptName(id: string) {
  return scripts.value.find(s => s.id === id)?.name ?? id
}

function formatTime(ts?: number) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString()
}

function formatInterval(ms?: number) {
  if (!ms) return '—'
  if (ms < 60000) return `${ms / 1000}秒`
  if (ms < 3600000) return `${ms / 60000}分钟`
  return `${ms / 3600000}小时`
}

// ── Add schedule ──────────────────────────────────────────────────────────────

const form = ref({
  open: false,
  scriptId: '',
  name: '',
  intervalMs: 60000,
})

function openForm() {
  form.value = {
    open: true,
    scriptId: scripts.value[0]?.id ?? '',
    name: '',
    intervalMs: 60000,
  }
}

async function saveSchedule() {
  const config: ScheduleConfig = {
    id: `sched-${Date.now()}`,
    scriptId: form.value.scriptId,
    name: form.value.name || scriptName(form.value.scriptId),
    intervalMs: form.value.intervalMs,
    enabled: true,
  }
  await window.ipcRenderer.invoke(IPC.TASK_SAVE_SCHEDULE, config)
  form.value.open = false
  await load()
}

async function toggleSchedule(id: string, enabled: boolean) {
  await window.ipcRenderer.invoke(IPC.TASK_TOGGLE_SCHEDULE, id, enabled)
  await load()
}

async function removeSchedule(id: string) {
  await window.ipcRenderer.invoke(IPC.TASK_REMOVE_SCHEDULE, id)
  await load()
}
</script>

<template>
  <div class="schedule-panel">
    <div class="panel-header">
      <span>定时调度</span>
      <button class="btn-add" @click="openForm">+ 添加</button>
    </div>

    <div class="schedule-list">
      <div v-for="s in schedules" :key="s.id" class="schedule-item">
        <div class="sched-main">
          <span class="sched-name">{{ s.name }}</span>
          <span class="sched-script">{{ scriptName(s.scriptId) }}</span>
        </div>
        <div class="sched-meta">
          <span>间隔: {{ formatInterval(s.intervalMs) }}</span>
          <span>上次: {{ formatTime(s.lastRunAt) }}</span>
        </div>
        <div class="sched-controls">
          <label class="toggle">
            <input
              type="checkbox"
              class="toggle-input"
              :checked="s.enabled"
              @change="toggleSchedule(s.id, ($event.target as HTMLInputElement).checked)"
            />
            <span class="toggle-slider" />
          </label>
          <button class="icon-btn danger" @click="removeSchedule(s.id)">✕</button>
        </div>
      </div>
      <div v-if="schedules.length === 0" class="empty-hint">暂无调度</div>
    </div>

    <!-- Add form -->
    <Teleport to="body">
      <div v-if="form.open" class="dialog-overlay" @click.self="form.open = false">
        <div class="dialog-box">
          <div class="dialog-title">添加定时调度</div>
          <div class="dialog-body">
            <div class="field-row">
              <label>脚本</label>
              <select v-model="form.scriptId" class="text-input">
                <option v-for="s in scripts" :key="s.id" :value="s.id">{{ s.name }}</option>
              </select>
            </div>
            <div class="field-row">
              <label>名称（可选）</label>
              <input v-model="form.name" class="text-input" placeholder="留空使用脚本名" />
            </div>
            <div class="field-row">
              <label>间隔（毫秒）</label>
              <input v-model.number="form.intervalMs" type="number" class="text-input" min="1000" />
            </div>
          </div>
          <div class="dialog-footer">
            <button class="btn-cancel" @click="form.open = false">取消</button>
            <button class="btn-save" @click="saveSchedule">保存</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.schedule-panel { display: flex; flex-direction: column; height: 100%; font-size: 13px; color: #ddd; }
.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid #2a2a2a;
  font-size: 12px;
  color: #aaa;
}
.schedule-list { flex: 1; overflow-y: auto; }
.schedule-item {
  padding: 10px 12px;
  border-bottom: 1px solid #1e1e1e;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sched-main { display: flex; justify-content: space-between; align-items: center; }
.sched-name { font-size: 13px; color: #eee; }
.sched-script { font-size: 11px; color: #666; }
.sched-meta { display: flex; gap: 12px; font-size: 11px; color: #666; }
.sched-controls { display: flex; align-items: center; gap: 8px; justify-content: flex-end; }
.empty-hint { color: #555; font-size: 12px; text-align: center; padding: 24px; }
.btn-add { padding: 4px 10px; background: #1a3a1a; border: 1px solid #2a5a2a; border-radius: 4px; color: #8f8; cursor: pointer; font-size: 12px; }
.icon-btn { background: none; border: none; color: #888; cursor: pointer; padding: 2px 6px; font-size: 13px; border-radius: 3px; }
.icon-btn.danger:hover { color: #f88; }
.toggle { display: inline-flex; align-items: center; cursor: pointer; }
.toggle-input { display: none; }
.toggle-slider {
  width: 36px; height: 20px;
  background: #3a3a3a;
  border-radius: 10px;
  position: relative;
  transition: background 0.2s;
}
.toggle-slider::after {
  content: '';
  position: absolute;
  width: 14px; height: 14px;
  background: #888;
  border-radius: 50%;
  top: 3px; left: 3px;
  transition: transform 0.2s, background 0.2s;
}
.toggle-input:checked + .toggle-slider { background: #4a9eff; }
.toggle-input:checked + .toggle-slider::after { transform: translateX(16px); background: #fff; }
/* Dialog */
.dialog-overlay {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.6);
  display: flex; align-items: center; justify-content: center;
  z-index: 1000;
}
.dialog-box {
  background: #1a1a1a;
  border: 1px solid #3a3a3a;
  border-radius: 8px;
  width: 320px;
}
.dialog-title { padding: 12px 16px; font-size: 14px; color: #eee; border-bottom: 1px solid #2a2a2a; }
.dialog-body { padding: 12px 16px; }
.dialog-footer { padding: 10px 16px; display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid #2a2a2a; }
.field-row { display: flex; flex-direction: column; gap: 3px; margin-bottom: 8px; }
.field-row label { font-size: 11px; color: #888; }
.text-input {
  background: #1e1e1e; border: 1px solid #3a3a3a; border-radius: 4px;
  color: #ddd; padding: 5px 8px; font-size: 12px; width: 100%; box-sizing: border-box;
}
.text-input:focus { outline: none; border-color: #4a9eff; }
.btn-cancel { padding: 6px 14px; background: #2a2a2a; border: 1px solid #3a3a3a; border-radius: 4px; color: #aaa; cursor: pointer; font-size: 13px; }
.btn-save { padding: 6px 14px; background: #1a3a6a; border: 1px solid #2a5a9a; border-radius: 4px; color: #7af; cursor: pointer; font-size: 13px; }
</style>
