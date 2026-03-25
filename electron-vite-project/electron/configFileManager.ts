import { PersistentFileManager } from './persistentFileManager'
import type { ConfigData } from '../src/types/ipc'

export class ConfigFileManager extends PersistentFileManager<ConfigData> {
  constructor(appRoot: string) {
    super(appRoot, 'config')
  }

  /** 读取当前配置（同步，直接从 ref） */
  load(): ConfigData | null {
    return this.ref.value
  }

  /** 保存配置（写入 ref，触发防抖写盘） */
  save(data: ConfigData): void {
    this.ref.value = data
  }
}
