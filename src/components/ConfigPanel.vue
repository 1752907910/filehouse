<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useConfigStore } from '../stores/configStore'
import { IPC } from '../types/ipc'
import type { ModuleDescriptor } from '../types/ipc'
import ParamFieldRenderer from './ParamFieldRenderer.vue'

const configStore = useConfigStore()
const modules = ref<ModuleDescriptor[]>([])

async function loadModules() {
  try {
    const all = await window.ipcRenderer.invoke(IPC.TASK_GET_MODULES) as ModuleDescriptor[]
    modules.value = all.filter(m => m.params && m.params.length > 0)
    // 打印所有模块的 params，确认 filelist 类型是否正确传递
    for (const m of modules.value) {
      console.log(`[ConfigPanel] module=${m.id} params=`, JSON.stringify(m.params))
    }
  } catch { /* main not ready */ }
}

onMounted(loadModules)

function get(moduleId: string, key: string, defaultVal: unknown): unknown {
  // 直接读响应式 data，确保 Vue 能追踪变更
  const v = configStore.data[moduleId]?.[key]
  return v !== undefined ? v : defaultVal
}

function set(moduleId: string, key: string, value: unknown) {
  configStore.setValue(moduleId, key, value)
}
</script>

<template>
  <div class="config-panel">
    <div v-for="mod in modules" :key="mod.id" class="module-section">
      <div class="module-title">{{ mod.name }}</div>
      <div v-if="mod.description" class="module-desc">{{ mod.description }}</div>

      <ParamFieldRenderer
        v-for="p in (mod.params as any[])"
        :key="p.key"
        :param="p"
        :model-value="get(mod.id, p.key, p.default ?? null)"
        @update:model-value="set(mod.id, p.key, $event)"
      />
    </div>

    <div v-if="modules.length === 0" class="empty-hint">暂无可配置模块</div>
  </div>
</template>

<style scoped>
.config-panel {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.module-section { display: flex; flex-direction: column; gap: 6px; }
.module-title {
  font-size: 11px;
  color: #888;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  padding-bottom: 5px;
  border-bottom: 1px solid #2a2a2a;
}
.module-desc { font-size: 11px; color: #555; margin-bottom: 2px; }
.empty-hint { color: #555; font-size: 12px; text-align: center; padding: 24px 0; }
</style>
