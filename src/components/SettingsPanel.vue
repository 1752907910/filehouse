<script setup lang="ts">
import { useAppSettingsStore } from '../stores/appSettingsStore'
import type { ThemeAccent } from '../stores/appSettingsStore'

const emit = defineEmits<{ close: [] }>()
const settings = useAppSettingsStore()

const accents: { value: ThemeAccent; label: string; color: string }[] = [
  { value: 'blue',   label: '蓝色',  color: '#4a9eff' },
  { value: 'green',  label: '绿色',  color: '#6dbf6d' },
  { value: 'purple', label: '紫色',  color: '#a78bfa' },
  { value: 'orange', label: '橙色',  color: '#fb923c' },
]
</script>

<template>
  <div class="settings-overlay" @click.self="emit('close')">
    <div class="settings-panel">
      <div class="panel-header">
        <span>设置</span>
        <button class="close-btn" @click="emit('close')">×</button>
      </div>

      <div class="section">
        <div class="section-title">主题颜色</div>
        <div class="accent-row">
          <button
            v-for="a in accents"
            :key="a.value"
            class="accent-btn"
            :class="{ active: settings.themeAccent === a.value }"
            :style="{ '--c': a.color }"
            @click="settings.set('themeAccent', a.value)"
          >
            <span class="dot" />
            {{ a.label }}
          </button>
        </div>
      </div>

      <div class="section">
        <div class="section-title">界面</div>
        <label class="toggle-row">
          <span>显示调试窗口按钮</span>
          <input
            type="checkbox"
            :checked="settings.showDebugButton"
            @change="settings.set('showDebugButton', ($event.target as HTMLInputElement).checked)"
          />
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
}

.settings-panel {
  width: 260px;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 8px 8px 0 0;
  padding: 0 0 12px;
  box-shadow: 0 -4px 24px rgba(0,0,0,0.4);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px 10px;
  border-bottom: 1px solid #2a2a2a;
  font-size: 13px;
  color: #ccc;
  font-weight: 500;
}

.close-btn {
  background: transparent;
  border: none;
  color: #666;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
}
.close-btn:hover { color: #f88; }

.section {
  padding: 10px 14px 4px;
}

.section-title {
  font-size: 10px;
  color: #555;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 8px;
}

.accent-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.accent-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  border-radius: 4px;
  color: #aaa;
  cursor: pointer;
  font-size: 12px;
  transition: border-color 0.15s, color 0.15s;
}
.accent-btn:hover { border-color: var(--c); color: #ddd; }
.accent-btn.active { border-color: var(--c); color: var(--c); background: #252525; }

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--c);
  flex-shrink: 0;
}

.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #aaa;
  cursor: pointer;
  padding: 4px 0;
}

input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--accent);
}
</style>
