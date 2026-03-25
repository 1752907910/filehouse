<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'

const store = useBrowserInstanceStore()

// Rename state
const editingId = ref<string | null>(null)
const editingName = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

// Context menu state
const ctxMenu = ref<{ x: number; y: number; instanceId: string; name: string } | null>(null)

async function addInstance() {
  await store.createInstance()
}

async function closeInstance(instanceId: string) {
  ctxMenu.value = null
  await store.closeInstance(instanceId)
}

function onContextMenu(instanceId: string, name: string, e: MouseEvent) {
  e.preventDefault()
  ctxMenu.value = { x: e.clientX, y: e.clientY, instanceId, name }
}

function startRename(instanceId: string, name: string) {
  ctxMenu.value = null
  editingId.value = instanceId
  editingName.value = name
  nextTick(() => inputRef.value?.select())
}

function commitRename() {
  if (editingId.value) {
    store.renameInstance(editingId.value, editingName.value)
  }
  editingId.value = null
}

function cancelRename() {
  editingId.value = null
}

function dismissMenu() {
  ctxMenu.value = null
}
</script>

<template>
  <div class="instance-tab-bar">
    <div
      v-for="inst in store.instances"
      :key="inst.id"
      class="instance-tab"
      :class="{ active: inst.id === store.activeInstanceId }"
      @click="store.setActiveInstance(inst.id)"
      @contextmenu="onContextMenu(inst.id, inst.name, $event)"
    >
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
      <span v-else class="tab-name">{{ inst.name }}</span>
    </div>

    <button class="add-btn" title="新建实例" @click="addInstance">+</button>
  </div>

  <!-- 右键菜单 -->
  <Teleport to="body">
    <div v-if="ctxMenu" class="ctx-overlay" @mousedown.self="dismissMenu">
      <div class="ctx-menu" :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }">
        <div class="ctx-item" @click="startRename(ctxMenu.instanceId, ctxMenu.name)">
          ✏️ 重命名
        </div>
        <div class="ctx-divider" />
        <div class="ctx-item ctx-danger" @click="closeInstance(ctxMenu.instanceId)">
          🗑 关闭实例
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.instance-tab-bar {
  display: flex;
  align-items: center;
  height: 36px;
  background: #111;
  border-bottom: 1px solid #2a2a2a;
  overflow-x: auto;
  flex-shrink: 0;
  gap: 1px;
  padding: 0 4px;
}

.instance-tab-bar::-webkit-scrollbar { height: 3px; }
.instance-tab-bar::-webkit-scrollbar-thumb { background: #3a3a3a; }

.instance-tab {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 12px;
  height: 28px;
  background: #1e1e1e;
  border: 1px solid #2a2a2a;
  border-radius: 4px 4px 0 0;
  cursor: pointer;
  white-space: nowrap;
  font-size: 12px;
  color: #888;
  transition: background 0.15s, color 0.15s;
  user-select: none;
}

.instance-tab:hover { background: #2a2a2a; color: #ccc; }
.instance-tab.active { background: #2a2a2a; color: #fff; border-bottom-color: #2a2a2a; }

.tab-name {
  max-width: 100px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rename-input {
  width: 90px;
  background: #111;
  color: #fff;
  border: 1px solid var(--accent);
  border-radius: 3px;
  padding: 1px 4px;
  font-size: 12px;
  outline: none;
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

.add-btn:hover { color: var(--accent); border-color: var(--accent); }

/* ── 右键菜单 ── */
.ctx-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
}

.ctx-menu {
  position: fixed;
  min-width: 130px;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 6px;
  padding: 4px 0;
  box-shadow: 0 4px 16px rgba(0,0,0,0.5);
  z-index: 10000;
}

.ctx-item {
  padding: 7px 14px;
  font-size: 12px;
  color: #ccc;
  cursor: pointer;
  transition: background 0.1s;
}

.ctx-item:hover { background: #2a2a2a; }
.ctx-danger { color: #f66; }
.ctx-danger:hover { background: #2a0e0e; }

.ctx-divider {
  height: 1px;
  background: #2a2a2a;
  margin: 3px 0;
}
</style>
