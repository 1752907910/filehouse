<script setup lang="ts">
import { IPC } from '../types/ipc'
import type { ModuleParam } from '../../electron/tasks/types'
import { onMounted } from 'vue'

const props = defineProps<{
  param: ModuleParam
  modelValue: unknown
}>()

const emit = defineEmits<{
  'update:modelValue': [value: unknown]
}>()

onMounted(() => {
  if ((props.param as any).type === 'filelist') {
    console.log('[ParamFieldRenderer] filelist param mounted:', props.param)
  }
})

function update(v: unknown) {
  emit('update:modelValue', v)
}

async function browseFile() {
  const rawFilters = (props.param as any).filters
  const filters = rawFilters ? JSON.parse(JSON.stringify(rawFilters)) : undefined
  const result = await window.ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE, {
    title: String(props.param.label),
    properties: ['openFile'],
    ...(filters ? { filters } : {}),
  }) as string | null
  if (result !== null) update(result)
}

async function browseFileList() {
  console.log('[browseFileList] 开始调用，channel:', IPC.DIALOG_OPEN_FILES)
  const rawFilters = (props.param as any).filters
  // 脱 Vue Proxy，避免 IPC 序列化失败
  const filters = rawFilters ? JSON.parse(JSON.stringify(rawFilters)) : undefined
  console.log('[browseFileList] filters:', filters)
  try {
    const results = await window.ipcRenderer.invoke(IPC.DIALOG_OPEN_FILES, {
      title: String(props.param.label),
      ...(filters ? { filters } : {}),
    }) as string[]
    console.log('[browseFileList] 返回结果:', results)
    if (results.length > 0) {
      const current = (props.modelValue as string[]) ?? []
      const merged = [...new Set([...current, ...results])]
      console.log('[browseFileList] 更新值:', merged)
      update(merged)
    } else {
      console.log('[browseFileList] 用户取消或未选择')
    }
  } catch (e) {
    console.error('[browseFileList] 调用失败:', e)
  }
}

async function browseFileSingle(index: number) {
  const rawFilters = (props.param as any).filters
  const filters = rawFilters ? JSON.parse(JSON.stringify(rawFilters)) : undefined
  const result = await window.ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE, {
    title: String(props.param.label),
    properties: ['openFile'],
    ...(filters ? { filters } : {}),
  }) as string | null
  if (result !== null) updateListItem(index, result)
}

async function browseDir() {
  const result = await window.ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE, {
    title: `选择 ${props.param.label}`,
    properties: ['openDirectory'],
  }) as string | null
  if (result !== null) update(result)
}

function addListItem() {
  const current = (props.modelValue as string[]) ?? []
  update([...current, ''])
}

function updateListItem(index: number, val: string) {
  const current = [...((props.modelValue as string[]) ?? [])]
  current[index] = val
  update(current)
}

function removeListItem(index: number) {
  const current = [...((props.modelValue as string[]) ?? [])]
  current.splice(index, 1)
  update(current)
}

function toggleMultiSelect(optValue: string) {
  const current = [...((props.modelValue as string[]) ?? [])]
  const idx = current.indexOf(optValue)
  if (idx === -1) current.push(optValue)
  else current.splice(idx, 1)
  update(current)
}

function jsonText(v: unknown): string {
  try { return JSON.stringify(v, null, 2) } catch { return '' }
}

function parseJson(raw: string) {
  try { update(JSON.parse(raw)) } catch { /* ignore invalid */ }
}
</script>

<template>
  <div class="param-row">
    <label class="param-label">{{ param.label }}</label>

    <!-- string -->
    <input
      v-if="param.type === 'string'"
      :value="modelValue as string"
      type="text"
      class="param-input"
      :placeholder="(param as any).placeholder"
      @input="update(($event.target as HTMLInputElement).value)"
    />

    <!-- number -->
    <input
      v-else-if="param.type === 'number'"
      :value="modelValue as number"
      type="number"
      class="param-input"
      :min="(param as any).min"
      :max="(param as any).max"
      @input="update(Number(($event.target as HTMLInputElement).value))"
    />

    <!-- boolean -->
    <label v-else-if="param.type === 'boolean'" class="toggle">
      <input
        :checked="modelValue as boolean"
        type="checkbox"
        class="toggle-input"
        @change="update(($event.target as HTMLInputElement).checked)"
      />
      <span class="toggle-slider" />
    </label>

    <!-- select -->
    <select
      v-else-if="param.type === 'select'"
      :value="modelValue as string"
      class="param-select"
      @change="update(($event.target as HTMLSelectElement).value)"
    >
      <option
        v-for="opt in (param as any).options"
        :key="opt.value"
        :value="opt.value"
      >{{ opt.label }}</option>
    </select>

    <!-- multiselect -->
    <div v-else-if="param.type === 'multiselect'" class="multiselect">
      <label
        v-for="opt in (param as any).options"
        :key="opt.value"
        class="multiselect-item"
      >
        <input
          type="checkbox"
          :checked="((modelValue as string[]) ?? []).includes(opt.value)"
          @change="toggleMultiSelect(opt.value)"
        />
        {{ opt.label }}
      </label>
    </div>

    <!-- filepath -->
    <div v-else-if="param.type === 'filepath'" class="file-row">
      <input :value="modelValue as string" type="text" class="param-input" readonly />
      <button class="browse-btn" @click="browseFile">浏览</button>
    </div>

    <!-- dirpath -->
    <div v-else-if="param.type === 'dirpath'" class="file-row">
      <input :value="modelValue as string" type="text" class="param-input" readonly />
      <button class="browse-btn" @click="browseDir">浏览</button>
    </div>

    <!-- textarea -->
    <textarea
      v-else-if="param.type === 'textarea'"
      :value="modelValue as string"
      class="param-textarea"
      :rows="(param as any).rows ?? 3"
      @input="update(($event.target as HTMLTextAreaElement).value)"
    />

    <!-- list -->
    <div v-else-if="param.type === 'list'" class="list-field">
      <div
        v-for="(item, idx) in ((modelValue as string[]) ?? [])"
        :key="idx"
        class="list-item"
      >
        <input
          :value="item"
          type="text"
          class="param-input"
          :placeholder="(param as any).placeholder"
          @input="updateListItem(idx, ($event.target as HTMLInputElement).value)"
        />
        <button class="list-remove-btn" @click="removeListItem(idx)">×</button>
      </div>
      <button class="list-add-btn" @click="addListItem">+ 添加</button>
    </div>

    <!-- filelist -->
    <div v-else-if="param.type === 'filelist'" class="list-field">
      <div
        v-for="(item, idx) in ((modelValue as string[]) ?? [])"
        :key="idx"
        class="list-item"
      >
        <input
          :value="item"
          type="text"
          class="param-input"
          readonly
        />
        <button class="browse-btn" @click="browseFileSingle(idx)">浏览</button>
        <button class="list-remove-btn" @click="removeListItem(idx)">×</button>
      </div>
      <button class="list-add-btn" @click="browseFileList">+ 选择图片</button>
    </div>

    <!-- json -->
    <textarea
      v-else-if="param.type === 'json'"
      :value="jsonText(modelValue)"
      class="param-textarea param-json"
      rows="4"
      @blur="parseJson(($event.target as HTMLTextAreaElement).value)"
    />
  </div>
</template>

<style scoped>
.param-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
}
.param-label {
  font-size: 11px;
  color: #888;
}
.param-input,
.param-textarea,
.param-select {
  background: #1e1e1e;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
  color: #ddd;
  padding: 5px 8px;
  font-size: 12px;
  width: 100%;
  box-sizing: border-box;
}
.param-textarea { resize: vertical; }
.param-json { font-family: monospace; font-size: 11px; }
.param-input:focus, .param-textarea:focus, .param-select:focus {
  outline: none;
  border-color: #4a9eff;
}
.file-row { display: flex; gap: 4px; }
.browse-btn {
  padding: 5px 8px;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
  color: #ddd;
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
}
.browse-btn:hover { background: #3a3a3a; }
.multiselect { display: flex; flex-direction: column; gap: 4px; }
.multiselect-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #ccc;
  cursor: pointer;
}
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
.list-field { display: flex; flex-direction: column; gap: 4px; }
.list-item { display: flex; gap: 4px; }
.list-remove-btn {
  padding: 4px 8px;
  background: #3a1a1a;
  border: 1px solid #5a2a2a;
  border-radius: 4px;
  color: #f88;
  cursor: pointer;
  font-size: 14px;
}
.list-remove-btn:hover { background: #5a2a2a; }
.list-add-btn {
  padding: 5px 8px;
  background: #1a2a1a;
  border: 1px solid #2a4a2a;
  border-radius: 4px;
  color: #8f8;
  cursor: pointer;
  font-size: 12px;
  text-align: left;
}
.list-add-btn:hover { background: #2a4a2a; }
</style>
