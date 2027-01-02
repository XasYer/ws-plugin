import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import plugin from '../../../lib/plugins/plugin.js'
import common from '../../../lib/common/common.js'

const run = promisify(execFile)
const directory = fileURLToPath(new URL('../', import.meta.url))
let updating = false

async function git (...args) {
  // 从压缩包安装时，禁止 Git 向上找到宿主仓库并误更新云崽。
  if (!existsSync(new URL('../.git', import.meta.url))) throw new Error('missing_repository')
  const { stdout } = await run('git', args, {
    cwd: directory, windowsHide: true, timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
  return stdout.trim()
}

function errorText (error) {
  if (error.message === 'missing_repository') return '未找到 ws-plugin 的 Git 仓库，请检查安装目录'
  if (error.code === 'ENOENT') return '未找到 Git，请先安装 Git'
  if (error.killed || /timed out/i.test(error.stderr)) return 'Git 操作超时，请检查网络连接'
  if (/conflict|overwritten|fast-forward|divergent/i.test(error.stderr + error.stdout)) return '本地修改或分支冲突，请检查插件目录的 git status'
  return 'Git 操作失败，请在插件目录检查仓库状态和远程连接'
}

async function restart (event) {
  try {
    const { Restart } = await import('../../other/restart.js')
    await new Restart(event).restart()
  } catch {
    await event.reply('自动重启不可用，请手动重启云崽')
  }
}

export class update extends plugin {
  constructor () {
    super({
      name: '[ws-plugin] 插件更新', event: 'message', priority: 1,
      rule: [
        { reg: /^#ws(插件)?(强制)?更新$/, fnc: 'update', permission: 'master' },
        { reg: /^#ws(插件)?更新日志$/, fnc: 'updateLog' }
      ]
    })
  }

  async update () {
    if (!this.e.isMaster) return false
    if (updating) return this.reply('更新正在进行，请勿重复操作')
    updating = true
    try {
      const before = await git('rev-parse', 'HEAD')
      const force = this.e.msg.includes('强制')
      await this.reply(force ? '开始强制更新' : '开始更新 ws-plugin')
      if (force && await git('status', '--porcelain', '--untracked-files=no')) {
        await git('stash', 'push', '--message', 'ws-plugin before forced update')
        await this.reply('本地已跟踪文件的修改已保存到 git stash，可在插件目录恢复')
      }
      await git('pull', force ? '--rebase' : '--ff-only')
      const after = await git('rev-parse', 'HEAD')
      const time = await git('log', '-1', '--format=%cd', '--date=format:%F %T')
      if (after === before) return this.reply(`ws-plugin 已是最新版本\n最后更新于 ${time}`)
      await this.reply(`ws-plugin 已更新，准备重启云崽\n最后更新于 ${time}`)
      await this.updateLog(before)
      setTimeout(() => restart(this.e).catch(() => logger.warn('[ws-plugin] 自动重启失败')), 2000)
    } catch (error) {
      // Git 错误可能包含带凭据的远程 URL，不能原样发到聊天或日志。
      await this.reply(errorText(error))
    } finally {
      updating = false
    }
    return true
  }

  async updateLog (before) {
    const range = typeof before === 'string' && /^[0-9a-f]{40,64}$/.test(before) ? [before + '..HEAD'] : []
    try {
      const log = await git('log', '-100', '--no-merges', '--format=[%cd] %s', '--date=format:%F %T', ...range)
      if (!log) return this.reply('暂无更新日志')
      const entries = log.split('\n')
      const title = `ws-plugin 更新日志，共 ${entries.length} 条`
      const content = entries.join('\n\n')
      const message = await common.makeForwardMsg?.(this.e, [content], title)
      await this.reply(message || title + '\n' + content)
    } catch (error) {
      await this.reply(errorText(error))
    }
    return true
  }
}
