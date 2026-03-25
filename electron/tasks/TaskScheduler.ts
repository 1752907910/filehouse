import type { ScheduleConfig } from './types'
import type { TaskRunner } from './TaskRunner'
import type { ScriptStore } from './ScriptStore'

/**
 * TaskScheduler — 基于 setInterval 的定时调度器。
 *
 * 上次未完成时跳过本次并记录 warn 日志。
 * start() 恢复所有已启用调度，stop() 清理所有定时器。
 */
export class TaskScheduler {
  private schedules = new Map<string, ScheduleConfig>()
  private timers = new Map<string, ReturnType<typeof setInterval>>()
  private inFlight = new Set<string>()

  constructor(
    private readonly runner: TaskRunner,
    private readonly scriptStore: ScriptStore
  ) {}

  addSchedule(config: ScheduleConfig): void {
    this.schedules.set(config.id, { ...config })
    this._persist()
    if (config.enabled) this._startTimer(config.id)
  }

  removeSchedule(id: string): void {
    this._stopTimer(id)
    this.schedules.delete(id)
    this._persist()
  }

  enableSchedule(id: string): void {
    const cfg = this.schedules.get(id)
    if (!cfg) return
    cfg.enabled = true
    this._persist()
    this._startTimer(id)
  }

  disableSchedule(id: string): void {
    const cfg = this.schedules.get(id)
    if (!cfg) return
    cfg.enabled = false
    this._persist()
    this._stopTimer(id)
  }

  getAll(): ScheduleConfig[] {
    return [...this.schedules.values()]
  }

  /** 启动所有已启用的调度（应用启动时调用） */
  start(): void {
    const saved = this.scriptStore.loadSchedules()
    for (const cfg of saved) {
      this.schedules.set(cfg.id, cfg)
      if (cfg.enabled) this._startTimer(cfg.id)
    }
  }

  /** 停止所有调度 */
  stop(): void {
    for (const id of this.timers.keys()) {
      this._stopTimer(id)
    }
  }

  /** 立即将当前调度配置写盘（退出前调用） */
  flush(): Promise<void> {
    return this._persist()
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private _startTimer(id: string): void {
    this._stopTimer(id) // clear existing
    const cfg = this.schedules.get(id)
    if (!cfg?.intervalMs) return

    const interval = setInterval(async () => {
      const current = this.schedules.get(id)
      if (!current?.enabled) return

      if (this.inFlight.has(id)) {
        this.runner.onLog?.({
          id: `skip-${Date.now()}`,
          executionId: id,
          time: Date.now(),
          level: 'warn',
          message: `[Scheduler] 调度 "${current.name}" 上次执行未完成，跳过本次`,
        })
        return
      }

      const script = this.scriptStore.loadScript(current.scriptId)
      if (!script) return

      this.inFlight.add(id)
      current.lastRunAt = Date.now()
      current.nextRunAt = Date.now() + (current.intervalMs ?? 0)

      try {
        await this.runner.run(script)
      } finally {
        this.inFlight.delete(id)
      }
    }, cfg.intervalMs)

    this.timers.set(id, interval)
  }

  private _stopTimer(id: string): void {
    const t = this.timers.get(id)
    if (t !== undefined) {
      clearInterval(t)
      this.timers.delete(id)
    }
  }

  private _persist(): Promise<void> {
    return this.scriptStore.saveSchedules([...this.schedules.values()])
  }
}
