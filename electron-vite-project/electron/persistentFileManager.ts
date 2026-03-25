import fs from 'node:fs'
import path from 'node:path'
import { FileWriteQueue } from './fileWriteQueue'

const DEBOUNCE_MS = 2000

/**
 * PersistentFileManager<T> — 响应式持久化基类。
 *
 * 子类通过 super(appRoot, name) 传入名称，
 * 文件路径自动推导为 `{appRoot}/{name}.json`。
 *
 * 通过 `ref.value` 读写数据：
 *   - 读：manager.ref.value
 *   - 写：manager.ref.value = newData  → 自动触发 2 秒防抖写入
 *
 * 退出前调用 flush() 立即写盘，再调用 FileWriteQueue.drain()。
 */
export abstract class PersistentFileManager<T> {
  readonly filePath: string

  private _timer: ReturnType<typeof setTimeout> | null = null
  private _dirty = false
  private readonly _holder: { value: T | null } = { value: null }

  /** 响应式数据引用，直接赋值即可触发防抖写入 */
  readonly ref: { value: T | null }

  constructor(appRoot: string, name: string) {
    this.filePath = path.join(appRoot, `${name}.json`)

    // Proxy 拦截 set，触发防抖；_holder 是真实存储，可绕过 Proxy 直接写
    this.ref = new Proxy(this._holder, {
      set: (target, prop, val) => {
        if (prop === 'value') {
          target.value = val
          this._schedule()
        }
        return true
      },
    })

    // 同步读取文件，直接写 _holder（绕过 Proxy，不触发防抖）
    try {
      if (fs.existsSync(this.filePath)) {
        this._holder.value = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as T
      }
    } catch (e) {
      console.warn(`[PersistentFileManager(${name})] Failed to read ${this.filePath}:`, e)
    }
  }

  /** 立即取消防抖计时器并写入当前值（退出前调用） */
  flush(): Promise<void> {
    if (this._timer !== null) {
      clearTimeout(this._timer)
      this._timer = null
    }
    if (!this._dirty || this._holder.value === null) return Promise.resolve()
    this._dirty = false
    return this._enqueue()
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private _schedule(): void {
    this._dirty = true
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = setTimeout(() => {
      this._timer = null
      if (this._dirty && this._holder.value !== null) {
        this._dirty = false
        this._enqueue().catch(e =>
          console.warn(`[${this.constructor.name}] Write failed:`, e)
        )
      }
    }, DEBOUNCE_MS)
  }

  private _enqueue(): Promise<void> {
    console.log(`[${this.constructor.name}] Writing → ${this.filePath}`)
    return FileWriteQueue.instance.enqueue(
      this.filePath,
      JSON.stringify(this._holder.value, null, 2)
    )
  }
}
