<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { buildConfig, connections } from './connections.js'
import Snippet from './Snippet.vue'

const selected = ref(1)
const drafts = reactive(connections.map(({ name, address }) => ({ name, address })))
const options = reactive({
  accounts: '123456789', strict: 'inherit', accessKey: 'Bearer',
  readOnly: true, closed: false, append: false
})
const inherited = {
  format: '', heartbeatInterval: '', messageRetentionDays: '',
  ignoreAt: '', onlyAt: '', ownPrefixes: false, prefixes: ''
}
const custom = reactive({ ...inherited })
const hasOverrides = computed(() => custom.format || custom.heartbeatInterval || custom.messageRetentionDays ||
  custom.ignoreAt || custom.onlyAt || custom.ownPrefixes)
const active = computed(() => connections[selected.value - 1])
const draft = computed(() => drafts[selected.value - 1])
const snippet = computed(() => buildConfig(active.value, { ...draft.value, ...options, ...custom }))

onMounted(() => {
  const type = Number(new URLSearchParams(location.search).get('type'))
  if (connections.some(item => item.type === type)) selected.value = type
})
</script>

<template>
  <form class="builder" autocomplete="off" @submit.prevent>
    <noscript>生成器需要 JavaScript。当前显示的是默认示例，也可使用下方的连接参数与示例。</noscript>
    <div class="builder-grid">
      <label>连接方式
        <select v-model="selected">
          <option v-for="c in connections" :key="c.type" :value="c.type">{{ c.type }} · {{ c.label }}</option>
        </select>
      </label>
      <label>连接名称 <input v-model="draft.name" type="text" spellcheck="false" /></label>
      <label class="wide">{{ selected === 1 || selected === 4 ? '应用接收地址' : '云崽监听地址' }}
        <input v-model="draft.address" type="text" spellcheck="false" :placeholder="active.address" />
        <small>{{ active.tip }}</small>
      </label>
      <label>Bot 账号 <input v-model="options.accounts" type="text" placeholder="123456789 或 all" spellcheck="false" />
        <small>多账号用逗号分隔，全部账号填 all。</small>
      </label>
      <label>鉴权前缀
        <select v-model="options.accessKey">
          <option>Bearer</option>
          <option>Token</option>
        </select>
        <small>按对端要求选择，令牌请在本机 YAML 中替换。</small>
      </label>
      <label>严格模式
        <select v-model="options.strict">
          <option value="inherit">继承全局</option>
          <option value="strict">开启 · 标准数值</option>
          <option value="native">关闭 · 原始 ID</option>
        </select>
        <small>旧版 dev 请保留“继承全局”。</small>
      </label>
      <label v-if="selected === 3">允许调用的 API
        <select v-model="options.readOnly">
          <option :value="true">仅查状态和登录信息</option>
          <option :value="false">全部动作</option>
        </select>
        <small>{{ options.readOnly ? '旧版可能忽略白名单，仅在本机测试。' : '仅对可信应用开放。可在 YAML 中指定允许的动作。' }}</small>
      </label>
    </div>
    <details class="extra">
      <summary>更多单连接设置 <span>{{ hasOverrides ? '已自定义' : '继承全局' }}</span></summary>
      <div class="builder-grid">
        <label>消息格式
          <select v-model="custom.format">
            <option value="">继承全局</option>
            <option value="array">消息段数组</option>
            <option value="string">CQ 码字符串</option>
          </select>
        </label>
        <label>心跳间隔（秒）
          <input v-model="custom.heartbeatInterval" type="text" inputmode="numeric" placeholder="留空继承，0 关闭" />
        </label>
        <label class="wide">消息映射保留天数
          <input v-model="custom.messageRetentionDays" type="text" inputmode="numeric" placeholder="留空继承，0 永久保留" />
          <small>每条映射实测约占 170～460 字节磁盘。共享账号按所有连接的最长需求清理。</small>
        </label>
        <label>忽略云崽的仅艾特限制
          <select v-model="custom.ignoreAt">
            <option value="">继承全局</option>
            <option value="true">忽略限制</option>
            <option value="false">遵循云崽设置</option>
          </select>
        </label>
        <label>本连接的消息触发条件
          <select v-model="custom.onlyAt">
            <option value="">继承全局</option>
            <option value="true">仅艾特或匹配前缀</option>
            <option value="false">不额外限制</option>
          </select>
        </label>
        <div class="wide">
          <label class="check"><input v-model="custom.ownPrefixes" type="checkbox" /> 单独设置前缀</label>
          <label v-if="custom.ownPrefixes">
            <input v-model="custom.prefixes" type="text" aria-label="消息前缀" placeholder="例如 /,助手" spellcheck="false" />
            <small>用逗号分隔。留空会清除继承的前缀，启用触发条件后只允许艾特。</small>
          </label>
        </div>
      </div>
      <small v-if="selected === 3">正向 HTTP 不上报事件，心跳、消息格式和触发条件在此端口不生效。</small>
      <small v-if="selected === 4">上报心跳还需要在本条配置中添加 reportMeta: true。</small>
      <button v-if="hasOverrides" type="button" class="inherit" @click="Object.assign(custom, inherited)">恢复本栏为继承全局</button>
    </details>
    <div class="builder-options">
      <label><input v-model="options.append" type="checkbox" /> 仅连接条目</label>
      <label><input v-model="options.closed" type="checkbox" /> 暂时停用</label>
    </div>
    <Snippet :snippet="snippet" />
  </form>
</template>

<style scoped>
.builder { margin: 24px 0; padding: 20px; border-radius: 18px; background: var(--vp-c-bg-soft); border: 1px solid var(--vp-c-divider); }
.builder-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px 18px; }
.wide { grid-column: 1 / -1; }
.builder label { font-size: 14px; font-weight: 600; }
.builder input[type="text"], .builder select { width: 100%; display: block; margin-top: 5px; font-weight: 450; }
.builder small { display: block; line-height: 1.6; font-size: 12px; margin-top: 5px; font-weight: 400; color: var(--vp-c-text-2); }
.extra { margin-top: 17px; border-block: 1px solid var(--ws-border); padding: 12px 0; }
.extra summary, .inherit { font-size: 14px; font-weight: 550; cursor: pointer; }
.extra summary span { float: right; font-size: 12px; color: var(--vp-c-text-2); }
.extra .builder-grid { margin: 15px 0 6px; }
.inherit { color: var(--vp-c-brand-1); margin-top: 10px; }
.builder-options, .builder-options label, .check { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.builder-options { gap: 18px; padding: 16px 0; }
.builder input[type="checkbox"] { accent-color: var(--vp-c-brand-1); cursor: pointer; }
@media(max-width: 600px) {
  .builder { margin: 16px -8px; padding: 13px; }
  .builder-grid { grid-template-columns: minmax(0,1fr); }
}
</style>
