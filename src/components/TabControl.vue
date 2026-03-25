<script setup lang="ts">
import { ref } from 'vue'

const activeTab = ref<'function' | 'config' | 'script'>('function')
</script>

<template>
  <div class="tab-control">
    <div class="tab-bar">
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'function' }"
        @click="activeTab = 'function'"
      >
        功能
      </button>
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'config' }"
        @click="activeTab = 'config'"
      >
        配置
      </button>
      <button
        class="tab-btn"
        :class="{ active: activeTab === 'script' }"
        @click="activeTab = 'script'"
      >
        脚本
      </button>
    </div>
    <div class="tab-content">
      <slot v-if="activeTab === 'function'" name="function" />
      <slot v-else-if="activeTab === 'config'" name="config" />
      <slot v-else name="script" />
    </div>
  </div>
</template>

<style scoped>
.tab-control {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.tab-bar {
  display: flex;
  border-bottom: 1px solid #333;
  flex-shrink: 0;
}

.tab-btn {
  flex: 1;
  padding: 8px 0;
  background: transparent;
  border: none;
  color: #aaa;
  cursor: pointer;
  font-size: 13px;
  transition: color 0.15s, background 0.15s;
}

.tab-btn:hover {
  color: #fff;
  background: #2a2a2a;
}

.tab-btn.active {
  color: #fff;
  border-bottom: 2px solid var(--accent);
  margin-bottom: -1px;
}

.tab-content {
  flex: 1;
  overflow-y: auto;
}
</style>
