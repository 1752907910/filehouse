import fs from 'node:fs'
import path from 'node:path'

interface WriteTask {
  filePath: string
  content: string
  resolve: () => void
  reject: (e: unknown) => void
}

/**
 * FileWriteQueue — 全局串行文件写入队列。
 *
 * 所有写入请求按提交顺序串行执行，避免多个管理器同时写同一文件时的竞争。
 * 程序退出前调用 drain() 等待所有待写任务完成，确保数据不丢失。
 *
 * 使用方式：
 *   FileWriteQueue.instance.enqueue(filePath, content)
 *   await FileWriteQueue.instance.drain()
 */
export class FileWriteQueue {
  private static _instance: FileWriteQueue | null = null

  static get instance(): FileWriteQueue {
    if (!this._instance) this._instance = new FileWriteQueue()
    return this._instance
  }

  private queue: WriteTask[] = []
  private running = false
  // 每个文件路径只保留最新一条待写任务（去重），避免高频写入堆积
  private pending = new Map<string, WriteTask>()

  /** 是否有待写任务（供外部判断是否需要 drain） */
  get hasPending(): boolean {
    return this.queue.length > 0 || this.running
  }

  /** 将写入任务加入队列，同一文件的旧任务会被新任务覆盖 */
  enqueue(filePath: string, content: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const task: WriteTask = { filePath, content, resolve, reject }

      // 如果该文件已有待执行任务，用新任务替换（旧任务直接 resolve，不写入）
      const existing = this.pending.get(filePath)
      if (existing) {
        existing.resolve() // 旧任务视为被合并，直接完成
        const idx = this.queue.indexOf(existing)
        if (idx !== -1) this.queue.splice(idx, 1)
      }

      this.pending.set(filePath, task)
      this.queue.push(task)
      this._pump()
    })
  }

  /** 等待所有待写任务完成（程序退出前调用） */
  async drain(): Promise<void> {
    if (this.queue.length === 0 && !this.running) return
    await new Promise<void>(resolve => {
      const check = () => {
        if (this.queue.length === 0 && !this.running) resolve()
        else setTimeout(check, 10)
      }
      check()
    })
  }

  private async _pump(): Promise<void> {
    if (this.running) return
    this.running = true

    while (this.queue.length > 0) {
      const task = this.queue.shift()!
      this.pending.delete(task.filePath)
      try {
        fs.mkdirSync(path.dirname(task.filePath), { recursive: true })
        fs.writeFileSync(task.filePath, task.content, 'utf-8')
        task.resolve()
      } catch (e) {
        console.warn(`[FileWriteQueue] Failed to write ${task.filePath}:`, e)
        task.reject(e)
      }
    }

    this.running = false
  }
}
