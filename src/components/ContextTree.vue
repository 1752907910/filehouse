<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'

const store = useBrowserInstanceStore()

// Collapsed state per instance
const collapsed = ref<Record<string, boolean>>({})

function toggleCollapse(instanceId: string) {
  collapsed.value[instanceId] = !collapsed.value[instanceId]
}

// Rename
const editingId = ref<string | null>(null)
const editingName = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

function startRename(instanceId: string, currentName: string, e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  editingId.value = instanceId
  editingName.value = currentName
  nextTick(() => inputRef.value?.select())
}

function commitRename() {
  if (editingId.value) store.renameInstance(editingId.value, editingName.value)
  editingId.value = null
}

function cancelRename() {
  editingId.value = null
}

async function addInstance() {
  await store.createInstance()
}

async function closeInstance(instanceId: string, e: MouseEvent) {
  e.stopPropagation()
  await store.closeInstance(instanceId)
}

async function addPage(instanceId: string, e: MouseEvent) {
  e.stopPropagation()
  await store.createPage(instanceId)
}

async function closePage(instanceId: string, pageId: string, e: MouseEvent) {
  e.stopPropagation()
  await store.closePage(instanceId, pageId)
}

function selectPage(instanceId: string, pageId: string) {
  store.setActiveInstance(instanceId)
  store.setActivePage(instanceId, pageId)
}

function isActivePage(instanceId: string, pageId: string) {
  return store.activeInstanceId === instanceId && store.activeInstance?.activePageId === pageId
}
</script>

<template>
  <div class="context-tree">
    <div class="tree-header">
      <span class="tree-title">上下文</span>
      <button class="add-instance-btn" title="新建实例" @click="addInstance">+</button>
    </div>

    <div class="tree-body">
      <div v-if="store.instances.length === 0" class="empty-hint">暂无实例</div>

      <div v-for="inst in store.instances" :key="inst.id" class="instance-node">
        <!-- Instance row -->
        <div
          class="instance-row"
          :class="{ active: inst.id === store.activeInstanceId }"
          @click="store.setActiveInstance(inst.id); (collapsed.value as unknown as Record<string, boolean>)[inst.id] = false"
          @contextmenu="startRename(inst.id, inst.name, $event)"
        >
          <span class="collapse-icon" @click.stop="toggleCollapse(inst.id)">
            {{ collapsed[inst.id] ? '▶' : '▼' }}
          </span>

          <input
            v-if="editingId === inst.id"
            ref="inputRef"
            v-model="editingName"
            class="rename-input"
            @blur="commitRename"
            @keydown.enter="commitRename"
            @keydown.esc="cancelRename"
            @click.stop
          />
          <span v-else class="instance-name">{{ inst.name }}</span>

          <span class="row-actions">
            <button class="icon-btn" title="新建页面" @click="addPage(inst.id, $event)">＋</button>
            <button class="icon-btn close" title="关闭实例" @click="closeInstance(inst.id, $event)">×</button>
          </span>
        </div>

        <!-- Pages -->
        <div v-if="!collapsed[inst.id]" class="pages-list">
          <div
            v-for="page in inst.pages"
            :key="page.id"
            class="page-row"
            :class="{ active: isActivePage(inst.id, page.id) }"
            @click="selectPage(inst.id, page.id)"
          >
            <span class="page-icon">
              <span v-if="page.isLoading" class="loading-dot">●</span>
              <span v-else>○</span>
            </span>
            <span class="page-name">{{ page.title || page.url || '新页面' }}</span>
            <button
              class="icon-btn close"
              title="关闭页面"
              @click="closePage(inst.id, page.id, $event)"
            >×</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.context-tree {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid #2a2a2a;
  max-height: 50%;
  min-height: 80px;
  flex-shrink: 0;
}

.tree-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  background: #161616;
  border-bottom: 1px solid #2a2a2a;
  flex-shrink: 0;
}

.tree-title {
  font-size: 11px;
  color: #666;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.add-instance-btn {
  background: transparent;
  border: 1px dashed #3a3a3a;
  color: #666;
  border-radius: 3px;
  width: 20px;
  height: 20px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color 0.15s, border-color 0.15s;
}

.add-instance-btn:hover {
  color: #4a9eff;
  border-color: #4a9eff;
}

.tree-body {
  overflow-y: auto;
  flex: 1;
}

.empty-hint {
  color: #444;
  font-size: 12px;
  padding: 12px 8px;
  text-align: center;
}

/* Instance row */
.instance-node {
  user-select: none;
}

.instance-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  cursor: pointer;
  font-size: 12px;
  color: #999;
  transition: background 0.1s;
}

.instance-row:hover {
  background: #222;
  color: #ccc;
}

.instance-row.active {
  background: #1e2a3a;
  color: #4a9eff;
}

.collapse-icon {
  font-size: 9px;
  color: #555;
  width: 12px;
  flex-shrink: 0;
  cursor: pointer;
}

.instance-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.rename-input {
  flex: 1;
  background: #111;
  color: #fff;
  border: 1px solid #4a9eff;
  border-radius: 3px;
  padding: 1px 4px;
  font-size: 12px;
  outline: none;
  min-width: 0;
}

.row-actions {
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.1s;
}

.instance-row:hover .row-actions {
  opacity: 1;
}

.icon-btn {
  background: transparent;
  border: none;
  color: #666;
  cursor: pointer;
  font-size: 12px;
  padding: 0 3px;
  border-radius: 2px;
  line-height: 1.4;
}

.icon-btn:hover {
  color: #aaa;
  background: #333;
}

.icon-btn.close:hover {
  color: #f88;
  background: #3a1a1a;
}

/* Page rows */
.pages-list {
  padding-left: 20px;
}

.page-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  cursor: pointer;
  font-size: 11px;
  color: #777;
  border-radius: 3px;
  transition: background 0.1s;
}

.page-row:hover {
  background: #1e1e1e;
  color: #bbb;
}

.page-row.active {
  background: #1a2a1a;
  color: #6dbf6d;
}

.page-icon {
  font-size: 8px;
  flex-shrink: 0;
  width: 12px;
}

.loading-dot {
  color: #4a9eff;
  animation: pulse 1s infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.page-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.page-row .icon-btn {
  opacity: 0;
  transition: opacity 0.1s;
}

.page-row:hover .icon-btn {
  opacity: 1;
}
</style>
