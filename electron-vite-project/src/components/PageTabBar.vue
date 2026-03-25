<script setup lang="ts">
import { computed } from 'vue'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'

const store = useBrowserInstanceStore()
const pages = computed(() => store.activePages)
const activePageId = computed(() => store.activePageId)
const activeInstanceId = computed(() => store.activeInstanceId)

async function addPage() {
  if (!activeInstanceId.value) return
  await store.createPage(activeInstanceId.value)
}

async function closePage(pageId: string, e: MouseEvent) {
  e.stopPropagation()
  if (!activeInstanceId.value) return
  await store.closePage(activeInstanceId.value, pageId)
}

function selectPage(pageId: string) {
  if (!activeInstanceId.value) return
  store.setActivePage(activeInstanceId.value, pageId)
}
</script>

<template>
  <div class="page-tab-bar">
    <div
      v-for="page in pages"
      :key="page.id"
      class="page-tab"
      :class="{ active: page.id === activePageId }"
      @click="selectPage(page.id)"
    >
      <span class="loading-dot" v-if="page.isLoading">●</span>
      <span class="tab-name">{{ page.title || page.url || '新页面' }}</span>
      <button class="close-btn" @click="closePage(page.id, $event)">×</button>
    </div>

    <button
      v-if="activeInstanceId"
      class="add-btn"
      title="新建页面"
      @click="addPage"
    >
      +
    </button>

    <div v-if="!activeInstanceId" class="no-instance-hint">无激活实例</div>
  </div>
</template>

<style scoped>
.page-tab-bar {
  display: flex;
  align-items: center;
  height: 36px;
  background: #161616;
  border-bottom: 1px solid #2a2a2a;
  overflow-x: auto;
  flex-shrink: 0;
  gap: 1px;
  padding: 0 4px;
}

.page-tab-bar::-webkit-scrollbar {
  height: 3px;
}

.page-tab-bar::-webkit-scrollbar-thumb {
  background: #3a3a3a;
}

.page-tab {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 10px 0 12px;
  height: 28px;
  background: #1e1e1e;
  border: 1px solid #2a2a2a;
  border-radius: 4px 4px 0 0;
  cursor: pointer;
  white-space: nowrap;
  font-size: 12px;
  color: #888;
  transition: background 0.15s, color 0.15s;
}

.page-tab:hover {
  background: #2a2a2a;
  color: #ccc;
}

.page-tab.active {
  background: #2a2a2a;
  color: #fff;
  border-bottom-color: #2a2a2a;
}

.loading-dot {
  color: var(--accent);
  font-size: 8px;
  animation: pulse 1s infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.tab-name {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.close-btn {
  background: transparent;
  border: none;
  color: #666;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  padding: 0 2px;
  border-radius: 2px;
}

.close-btn:hover {
  color: #f88;
  background: #3a1a1a;
}

.add-btn {
  padding: 0 10px;
  height: 28px;
  background: transparent;
  border: 1px dashed #3a3a3a;
  border-radius: 4px;
  color: #666;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  flex-shrink: 0;
  transition: color 0.15s, border-color 0.15s;
}

.add-btn:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.no-instance-hint {
  color: #444;
  font-size: 12px;
  padding: 0 8px;
}
</style>
