<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import Sidebar from './components/Sidebar.vue'
import ViewerArea from './components/ViewerArea.vue'
import DebugPanel from './components/DebugPanel.vue'
import { useConfigStore } from './stores/configStore'
import { useBrowserInstanceStore } from './stores/browserInstanceStore'
import { useAppSettingsStore } from './stores/appSettingsStore'

const isDebugWindow = ref(location.hash === '#debug' || location.href.includes('#debug'))
const configStore = useConfigStore()
const instanceStore = useBrowserInstanceStore()
const appSettings = useAppSettingsStore()

// ── Sidebar resize ────────────────────────────────────────────────────────────
const SIDEBAR_MIN = 180
const SIDEBAR_MAX = 600
const sidebarWidth = ref(260)

function onResizerMousedown(e: MouseEvent) {
  e.preventDefault()
  const startX = e.clientX
  const startW = sidebarWidth.value

  function onMove(ev: MouseEvent) {
    const delta = ev.clientX - startX
    sidebarWidth.value = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startW + delta))
  }
  function onUp() {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// ── Accent color ──────────────────────────────────────────────────────────────
const accentMap: Record<string, { accent: string; dim: string; border: string }> = {
  blue:   { accent: '#4a9eff', dim: 'rgba(74,158,255,0.15)',  border: 'rgba(74,158,255,0.35)' },
  green:  { accent: '#6dbf6d', dim: 'rgba(109,191,109,0.15)', border: 'rgba(109,191,109,0.35)' },
  purple: { accent: '#a78bfa', dim: 'rgba(167,139,250,0.15)', border: 'rgba(167,139,250,0.35)' },
  orange: { accent: '#fb923c', dim: 'rgba(251,146,60,0.15)',  border: 'rgba(251,146,60,0.35)' },
}

function applyAccent(accent: string) {
  const vars = accentMap[accent] ?? accentMap.blue
  const root = document.documentElement.style
  root.setProperty('--accent', vars.accent)
  root.setProperty('--accent-dim', vars.dim)
  root.setProperty('--accent-border', vars.border)
}

applyAccent(appSettings.themeAccent)
watch(() => appSettings.themeAccent, applyAccent)

onMounted(async () => {
  if (isDebugWindow.value) return
  await configStore.load()
  await instanceStore.init()
})
</script>

<template>
  <DebugPanel v-if="isDebugWindow" />
  <div v-else class="app-layout">
    <Sidebar :style="{ width: sidebarWidth + 'px', minWidth: sidebarWidth + 'px' }" />
    <div class="resizer" @mousedown="onResizerMousedown" />
    <ViewerArea />
  </div>
</template>

<style scoped>
.app-layout {
  display: flex;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}

.resizer {
  width: 4px;
  flex-shrink: 0;
  cursor: col-resize;
  background: transparent;
  transition: background 0.15s;
  position: relative;
  z-index: 10;
}
.resizer:hover,
.resizer:active {
  background: var(--accent);
}
</style>
