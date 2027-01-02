import { fileURLToPath } from 'node:url'
import cfg from '../../../lib/config/config.js'
import { cfgSchema } from '../config/system/cfg_system.js'
import { ConfigStore } from './configStore.js'

class Config extends ConfigStore {
  get masterQQ () { return cfg.masterQQ ?? [] }
  get master () { return cfg.master ?? {} }
  get other () { return cfg.getOther?.() ?? {} }
  get blackGroup () { return this.other.blackGroup }
  get whiteGroup () { return this.other.whiteGroup }
  get blackQQ () { return this.other.blackQQ ?? this.other.blackUser }

  get heartbeatInterval () { return this.getDefOrConfig('ws-config').heartbeatInterval }
  get strictMode () { return this.getDefOrConfig('ws-config').strictMode }
  get messagePostFormat () { return this.getDefOrConfig('ws-config').messagePostFormat }
  get ignoreOnlyReplyAt () { return this.getDefOrConfig('ws-config').ignoreOnlyReplyAt }
  get onlyReplyAt () { return this.getDefOrConfig('ws-config').onlyReplyAt }
  get servers () { return this.getDefOrConfig('ws-config').servers }
  get messageRetentionDays () { return this.getDefOrConfig('ws-config').messageRetentionDays }

  get noMsgStart () { return this.getDefOrConfig('msg-config').noMsgStart }
  get noMsgInclude () { return this.getDefOrConfig('msg-config').noMsgInclude }
  get howToMaster () { return this.getDefOrConfig('msg-config').howToMaster }
  get disconnectToMaster () { return this.getDefOrConfig('msg-config').disconnectToMaster }
  get reconnectToMaster () { return this.getDefOrConfig('msg-config').reconnectToMaster }
  get firstconnectToMaster () { return this.getDefOrConfig('msg-config').firstconnectToMaster }
  get noGroup () { return this.getDefOrConfig('msg-config').noGroup }
  get yesGroup () { return this.getDefOrConfig('msg-config').yesGroup }
  get ignoreSelf () { return this.getDefOrConfig('msg-config').ignoreSelf }
  get reportUnhandledOnly () { return this.getDefOrConfig('msg-config').reportUnhandledOnly }
  get muteStop () { return this.getDefOrConfig('msg-config').muteStop }
  get toImgID () { return this.getDefOrConfig('msg-config').toImgID }
  get toImgNoTitle () { return this.getDefOrConfig('msg-config').toImgNoTitle }
  get renderScale () { return this.getDefOrConfig('msg-config').renderScale }
  get tempMsgReport () { return this.getDefOrConfig('msg-config').tempMsgReport }

  get groupAdmin () { return this.getDefOrConfig('notice-config').groupAdmin }
  get groupDecrease () { return this.getDefOrConfig('notice-config').groupDecrease }
  get groupIncrease () { return this.getDefOrConfig('notice-config').groupIncrease }
  get groupBan () { return this.getDefOrConfig('notice-config').groupBan }
  get groupUpload () { return this.getDefOrConfig('notice-config').groupUpload }
  get groupLuckyKing () { return this.getDefOrConfig('notice-config').groupLuckyKing }
  get groupHonor () { return this.getDefOrConfig('notice-config').groupHonor }
  get friendIncrease () { return this.getDefOrConfig('notice-config').friendIncrease }
  get groupRecall () { return this.getDefOrConfig('notice-config').groupRecall }
  get friendRecall () { return this.getDefOrConfig('notice-config').friendRecall }
  get groupPoke () { return this.getDefOrConfig('notice-config').groupPoke }
  get friendPoke () { return this.getDefOrConfig('notice-config').friendPoke }

  get friendAdd () { return this.getDefOrConfig('request-config').friendAdd }
  get groupInvite () { return this.getDefOrConfig('request-config').groupInvite }
  get groupAdd () { return this.getDefOrConfig('request-config').groupAdd }

  getCfgSchema () { return cfgSchema }

  getCfgSchemaMap () {
    const result = {}
    for (const group of Object.values(cfgSchema)) {
      for (const [cfgKey, item] of Object.entries(group.cfg)) {
        result[item.key] = { ...item, cfgKey }
      }
    }
    return result
  }
}

export default new Config(fileURLToPath(new URL('../config/', import.meta.url)))
