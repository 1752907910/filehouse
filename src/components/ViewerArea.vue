<script setup lang="ts">
import InstanceTabBar from './InstanceTabBar.vue'
import PageTabBar from './PageTabBar.vue'
import WebViewContainer from './WebViewContainer.vue'
</script>

<template>
  <div class="viewer-area">
    <InstanceTabBar />
    <PageTabBar />
    <WebViewContainer />
  </div>
</template>

<style scoped>
.viewer-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}
</style>
