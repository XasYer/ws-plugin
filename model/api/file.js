import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TMP_DIR } from '../temp.js'
import { downloadFile } from '../net.js'
import { isOneBot } from '../bots.js'
import { callOneBot } from './onebot.js'
import { mapUserFields } from './contacts.js'
import { invoke, requireFields } from './error.js'

function groupFs (ctx, params) {
  return ctx.bot.pickGroup?.(params.group_id)?.fs
}

async function listFiles (ctx, params, folder) {
  const response = await invoke(groupFs(ctx, params), 'ls', folder)
  const data = response?.data ?? response
  const group_id = await ctx.values.group(params.group_id)
  // TRSS OneBot 直接返回 {files, folders}。ICQQ 则混合返回文件和目录。
  if (!Array.isArray(data)) {
    const files = await mapUserFields(data.files ?? [], ['uploader'], ctx.values)
    const folders = await mapUserFields(data.folders ?? [], ['creator'], ctx.values)
    return {
      files: files.map(item => ({ ...item, group_id: ctx.values.strict ? group_id : item.group_id ?? group_id })),
      folders: folders.map(item => ({ ...item, group_id: ctx.values.strict ? group_id : item.group_id ?? group_id }))
    }
  }
  const files = []
  const folders = []
  const names = new Map()
  const userIds = await ctx.values.users(data.map(item => item.user_id ?? 0))
  for (const [index, item] of data.entries()) {
    if (!names.has(item.user_id)) {
      const member = ctx.bot.gml?.get(params.group_id)?.get(item.user_id)
      let name = member?.card || member?.nickname || item.nickname
      if (!name && item.user_id != null && ctx.bot.getStrangerInfo) {
        try {
          name = (await ctx.bot.getStrangerInfo(item.user_id))?.nickname
        } catch {
          // 昵称不可用不影响群文件信息。
        }
      }
      names.set(item.user_id, name ?? '')
    }
    const nickname = names.get(item.user_id)
    if (item.is_dir) {
      folders.push({
        group_id, folder_id: item.fid, folder_name: item.name, create_time: item.create_time,
        creator: userIds[index], creator_name: nickname, total_file_count: item.file_count
      })
    } else {
      files.push({
        group_id, file_id: item.fid, file_name: item.name, busid: item.busid, file_size: item.size,
        upload_time: item.create_time, dead_time: item.duration, modify_time: item.modify_time ?? item.create_time,
        download_times: item.download_times, uploader: userIds[index], uploader_name: nickname
      })
    }
  }
  return { files, folders }
}

export const fileApi = {
  async upload_group_file (ctx, params) {
    requireFields(params, 'file', 'name')
    await invoke(groupFs(ctx, params), 'upload', params.file, params.folder || '/', params.name)
  },
  async delete_group_file (ctx, params) {
    requireFields(params, 'file_id')
    await invoke(groupFs(ctx, params), 'rm', params.file_id, params.busid)
  },
  async create_group_file_folder (ctx, params) {
    requireFields(params, 'name')
    await invoke(groupFs(ctx, params), 'mkdir', params.name)
  },
  async delete_group_folder (ctx, params) {
    requireFields(params, 'folder_id')
    const fs = groupFs(ctx, params)
    if (isOneBot(ctx.bot) && !fs?.rmdir) {
      await callOneBot(ctx.bot, 'delete_group_folder', { group_id: params.group_id, folder_id: params.folder_id })
      return
    }
    await invoke(fs, typeof fs?.rmdir === 'function' ? 'rmdir' : 'rm', params.folder_id)
  },
  async get_group_file_system_info (ctx, params) {
    const result = await invoke(groupFs(ctx, params), 'df')
    const fs = result?.data ?? result
    return {
      file_count: fs.file_count ?? 0, limit_count: fs.limit_count ?? fs.max_file_count ?? 0,
      used_space: fs.used_space ?? fs.used ?? 0, total_space: fs.total_space ?? fs.total ?? 0
    }
  },
  get_group_root_files: (ctx, params) => listFiles(ctx, params),
  async get_group_files_by_folder (ctx, params) {
    requireFields(params, 'folder_id')
    return listFiles(ctx, params, params.folder_id)
  },
  async get_group_file_url (ctx, params) {
    requireFields(params, 'file_id')
    const file = await invoke(groupFs(ctx, params), 'download', params.file_id, params.busid)
    return { url: file?.url ?? file?.data?.url }
  },
  async upload_private_file ({ bot }, params) {
    requireFields(params, 'user_id', 'file')
    await invoke(bot.pickFriend?.(params.user_id), 'sendFile', params.file, params.name)
  },
  async download_file (ctx, params) {
    requireFields(params, 'url')
    return { file: await downloadFile(params.url, join(TMP_DIR, randomUUID())) }
  }
}
