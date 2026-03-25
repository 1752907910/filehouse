import fs from 'node:fs'
import path from 'node:path'
import { FileWriteQueue } from '../fileWriteQueue'
import type { Script, ScheduleConfig } from './types'

/**
 * ScriptStore — 脚本和调度配置的持久化存储。
 * 存储路径：{appRoot}/tasks/scripts.json, {appRoot}/tasks/schedules.json
 * 写入通过 FileWriteQueue 串行执行，避免并发竞争。
 */
export class ScriptStore {
  private readonly tasksDir: string
  private readonly scriptsPath: string
  private readonly schedulesPath: string

  constructor(appRoot: string) {
    this.tasksDir = path.join(appRoot, 'tasks')
    this.scriptsPath = path.join(this.tasksDir, 'scripts.json')
    this.schedulesPath = path.join(this.tasksDir, 'schedules.json')
  }

  // ── Scripts ───────────────────────────────────────────────────────────────

  saveScript(script: Script): void {
    const all = this._readScripts()
    all.set(script.id, script)
    this._writeJson(this.scriptsPath, [...all.values()])
  }

  loadScript(id: string): Script | null {
    return this._readScripts().get(id) ?? null
  }

  loadAll(): Script[] {
    return [...this._readScripts().values()]
  }

  deleteScript(id: string): void {
    const all = this._readScripts()
    all.delete(id)
    this._writeJson(this.scriptsPath, [...all.values()])
  }

  // ── Schedules ─────────────────────────────────────────────────────────────

  saveSchedules(configs: ScheduleConfig[]): Promise<void> {
    return this._writeJson(this.schedulesPath, configs)
  }

  loadSchedules(): ScheduleConfig[] {
    try {
      if (!fs.existsSync(this.schedulesPath)) return []
      return JSON.parse(fs.readFileSync(this.schedulesPath, 'utf-8')) as ScheduleConfig[]
    } catch (e) {
      console.warn('[ScriptStore] Failed to read schedules:', e)
      return []
    }
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private _readScripts(): Map<string, Script> {
    try {
      if (!fs.existsSync(this.scriptsPath)) return new Map()
      const arr = JSON.parse(fs.readFileSync(this.scriptsPath, 'utf-8')) as Script[]
      return new Map(arr.map(s => [s.id, s]))
    } catch (e) {
      console.warn('[ScriptStore] Failed to read scripts:', e)
      return new Map()
    }
  }

  private _writeJson(filePath: string, data: unknown): Promise<void> {
    return FileWriteQueue.instance
      .enqueue(filePath, JSON.stringify(data, null, 2))
      .catch(e => { console.warn(`[ScriptStore] Write failed (${filePath}):`, e) })
  }
}
