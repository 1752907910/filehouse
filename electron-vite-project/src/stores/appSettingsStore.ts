import { defineStore } from 'pinia'

export type ThemeAccent = 'blue' | 'green' | 'purple' | 'orange'

interface AppSettings {
  showDebugButton: boolean
  themeAccent: ThemeAccent
}

const STORAGE_KEY = 'app-settings'

function loadFromStorage(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...defaults(), ...JSON.parse(raw) }
  } catch {}
  return defaults()
}

function defaults(): AppSettings {
  return { showDebugButton: true, themeAccent: 'blue' }
}

export const useAppSettingsStore = defineStore('appSettings', {
  state: (): AppSettings => loadFromStorage(),

  actions: {
    set<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
      (this as AppSettings)[key] = value
      this._save()
    },
    _save() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        showDebugButton: this.showDebugButton,
        themeAccent: this.themeAccent,
      }))
    },
  },
})
