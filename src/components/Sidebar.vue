<script setup lang="ts">
import { ref } from 'vue'
import TabControl from './TabControl.vue'
import FunctionPanel from './FunctionPanel.vue'
import ConfigPanel from './ConfigPanel.vue'
import ScriptEditor from './ScriptEditor.vue'
import SettingsPanel from './SettingsPanel.vue'
import { IPC } from '../types/ipc'
import { useAppSettingsStore } from '../stores/appSettingsStore'

const settings = useAppSettingsStore()
const showSettings = ref(false)

function openDebugWindow() {
  window.ipcRenderer.invoke(IPC.DEBUG_OPEN_WINDOW)
}
</script>

<template>
  <aside class="sidebar">
    <TabControl>
      <template #function>
        <FunctionPanel />
      </template>
      <template #config>
        <ConfigPanel />
      </template>
      <template #script>
        <ScriptEditor />
      </template>
    </TabControl>

    <div class="bottom-bar">
      <button
        v-if="settings.showDebugButton"
        class="bottom-btn debug"
        @click="openDebugWindow"
      >🐛 调试</button>
      <button class="bottom-btn settings" @click="showSettings = true">⚙ 设置</button>
    </div>

    <SettingsPanel v-if="showSettings" @close="showSettings = false" />
  </aside>
</template>

<style scoped>
.sidebar {
  height: 100%;
  background: #1a1a1a;
  border-right: 1px solid #2a2a2a;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bottom-bar {
  flex-shrink: 0;
  display: flex;
  gap: 6px;
  padding: 8px;
}

.bottom-btn {
  flex: 1;
  padding: 7px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  border: 1px solid;
  transition: background 0.15s;
}

.bottom-btn.debug {
  background: #1e2a1e;
  color: #6dbf6d;
  border-color: #2d4a2d;
}
.bottom-btn.debug:hover { background: #2a3d2a; }

.bottom-btn.settings {
  background: #1e1e2a;
  color: #7a8fff;
  border-color: #2d2d4a;
}
.bottom-btn.settings:hover { background: #252540; }
</style>
