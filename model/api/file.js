import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TMP_DIR } from '../tool.js'
import common from '../../../../lib/common/common.js'

export function createFileApi (state) {
  const { bot, name } = state
  return {
    upload_group_file: async params => {
      await bot.pickGroup(params.group_id).fs?.upload?.(params.file, params.folder || '/', params.name)
    },
    // 删除群文件
    delete_group_file: async params => {
      await bot.pickGroup(params.group_id).fs?.rm?.(params.file_id)
    },
    // 创建群文件文件夹
    create_group_file_folder: async params => {
      await bot.pickGroup(params.group_id).fs?.mkdir?.(params.name)
    },
    // 删除群文件文件夹
    delete_group_folder: async params => {
      await bot.pickGroup(params.group_id).fs?.rm?.(params.folder_id)
    },
    // 获取群文件系统信息
    get_group_file_system_info: async params => {
      let ret = await bot.pickGroup(params.group_id).fs?.df?.()
      state.responseData = {
        file_count: ret?.file_count || 0,
        limit_count: ret?.max_file_count || 0,
        used_space: ret?.used || 0,
        total_space: ret?.total || 0
      }
    },
    // 获取群根目录文件列表
    get_group_root_files: async (params) => {
      let list = await bot.pickGroup(params.group_id).fs?.ls?.()
      let files = []
      let folders = []
      let nickname = {}
      if (Array.isArray(list) && list.length > 0) {
        for (const item of list) {
          let user_id = item.user_id
          if (!nickname[user_id]) {
            nickname[user_id] = (await bot.getStrangerInfo(item.user_id)).nickname
          }
          if (item.is_dir) {
            folders.push({
              group_id: params.group_id,
              folder_id: item.fid,
              folder_name: item.name,
              create_time: item.create_time,
              creator: item.user_id,
              creator_name: nickname[user_id],
              total_file_count: item.file_count
            })
          } else {
            files.push({
              group_id: params.group_id,
              file_id: item.fid,
              file_name: item.name,
              busid: item.busid,
              file_size: item.size,
              upload_time: item.create_time,
              dead_time: item.duration,
              modify_time: item.create_time,
              download_times: item.download_times,
              uploader: item.user_id,
              uploader_name: nickname[user_id]
            })
          }
        }
      }
      state.responseData = {
        files,
        folders
      }
    },
    // 获取群子目录文件列表
    get_group_files_by_folder: async params => {
      let list = await bot.pickGroup(params.group_id).fs?.ls?.(params.folder_id)
      let files = []
      let folders = []
      let nickname = {}
      if (Array.isArray(list) && list.length > 0) {
        for (const item of list) {
          let user_id = item.user_id
          if (!nickname[user_id]) {
            nickname[user_id] = (await bot.getStrangerInfo(item.user_id)).nickname
          }
          if (item.is_dir) {
            folders.push({
              group_id: params.group_id,
              folder_id: item.fid,
              folder_name: item.name,
              create_time: item.create_time,
              creator: item.user_id,
              creator_name: nickname[user_id],
              total_file_count: item.file_count
            })
          } else {
            files.push({
              group_id: params.group_id,
              file_id: item.fid,
              file_name: item.name,
              busid: item.busid,
              file_size: item.size,
              upload_time: item.create_time,
              dead_time: item.duration,
              modify_time: item.create_time,
              download_times: item.download_times,
              uploader: item.user_id,
              uploader_name: nickname[user_id]
            })
          }
        }
      }
      state.responseData = {
        files,
        folders
      }
    },
    // 获取群文件资源链接
    get_group_file_url: async params => {
      let file = await bot.pickGroup(params.group_id).fs?.download?.(params.file_id)
      state.responseData = {
        url: file?.url
      }
    },
    // 上传私聊文件
    upload_private_file: async params => {
      await bot.pickFriend(params.user_id).sendFile?.(params.file, params.name)
    },

    // 下载文件到缓存目录
    download_file: async params => {
      // 暂不支持 headers 自定义请求头
      const file = join(TMP_DIR, randomUUID({ disableEntropyCache: true }))
      if (await common.downFile(params.url, file)) {
        state.responseData = {
          file
        }
      }
    },
  }
}
