import { defineStore } from 'pinia'
import { IPC } from '../types/ipc'
import type { ConfigData } from '../types/ipc'

export const useConfigStore = defineStore('config', {
  state: () => ({
    data: {} as ConfigData,
  }),

  actions: {
    async load(): Promise<void> {
      try {
        const saved = await window.ipcRenderer.invoke(IPC.CONFIG_LOAD) as ConfigData | null
        if (saved && typeof saved === 'object') {
          this.data = saved
        }
      } catch (e) {
        console.warn('[ConfigStore] Failed to load config, using defaults:', e)
      }
    },

    async save(): Promise<void> {
      try {
        // toRaw 确保传给 IPC 的是纯对象，不是 Proxy
        const raw = JSON.parse(JSON.stringify(this.data))
        await window.ipcRenderer.invoke(IPC.CONFIG_SAVE, raw)
      } catch (e) {
        console.warn('[ConfigStore] Failed to save config:', e)
      }
    },

    getValue(moduleId: string, fieldId: string): unknown {
      return this.data[moduleId]?.[fieldId]
    },

    setValue(moduleId: string, fieldId: string, value: unknown): void {
      // 用 $patch 确保 Pinia 响应式正确追踪深层变更
      this.$patch((state) => {
        if (!state.data[moduleId]) state.data[moduleId] = {}
        state.data[moduleId][fieldId] = value
      })
      this.save()
    },
  },
})
