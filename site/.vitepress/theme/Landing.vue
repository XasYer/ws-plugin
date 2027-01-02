<script setup>
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import Snippet from './Snippet.vue'
import { buildConfig, connections } from './connections.js'

const examples = connections.map(item => ({ ...item, snippet: buildConfig(item) }))
const sampleYamls = examples.map(item => item.snippet.yaml)
const active = ref(examples[0])
const builderLink = computed(() => withBase('/guide/connections.html') + '?type=' + active.value.type)
const guides = [
  { title: '多 Bot 路由', detail: '在一个端口上区分账号和会话', link: '/onebot/routing.html', path: 'M4 4h5v5H4zM15 4h5v5h-5zM9.5 15h5v5h-5zM6.5 9v3h11V9M12 12v3' },
  { title: 'API 动作索引', detail: '查找动作名、分类和用途', link: '/onebot/actions.html', path: 'M7 6 1.5 12 7 18M17 6l5.5 6-5.5 6M14 3 10 21' },
  { title: '存储与迁移', detail: '备份旧数据库，估算映射容量', link: '/storage.html', path: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0' }
]
</script>

<template>
  <main class="landing">
    <section class="intro">
      <div class="intro-copy">
        <a class="dev-label" :href="withBase('/guide/start.html#确认版本')">
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <circle cx="4" cy="3" r="1.8" /><circle cx="4" cy="13" r="1.8" /><circle cx="12" cy="4" r="1.8" />
            <path d="M4 5v6m8-5q0 3-4 3t-4 3" />
          </svg>
          dev 分支文档
        </a>
        <h1>连接云崽与<br><span>OneBot v11</span></h1>
        <p>让 Miao-Yunzai 和 TRSS-Yunzai 通过 WebSocket 或 HTTP 收发消息、上报事件，接入多个 Bot 账号。</p>
        <div class="intro-actions">
          <a class="start" :href="withBase('/guide/start.html')">
            快速开始
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </a>
          <a class="builder-link" :href="builderLink">
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h10m5 0h3M3 17h3m5 0h10"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/></svg>
            配置生成器
          </a>
        </div>
      </div>
      <img :src="withBase('/bridge.svg')" class="bridge" width="610" height="426" alt="消息气泡与应用终端通过 ws-plugin 双向连接" fetchpriority="high" />
    </section>

    <section aria-labelledby="connection-title" class="playground">
      <div class="section-heading">
        <h2 id="connection-title">选择连接方式</h2>
        <a :href="withBase('/config/servers.html')">全部连接参数 <span aria-hidden="true">→</span></a>
      </div>
      <div class="play-grid">
        <div class="protocols" role="group" aria-label="切换连接方式">
          <button v-for="item in examples" :key="item.type" type="button"
            :aria-pressed="active.type === item.type" @click="active = item">
            <span class="direction">
              <svg v-if="item.protocol === 'WS'" width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 8h17l-4-4m5 12H4l4 4"/>
              </svg>
              <svg v-else width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4.5h16v15H4zM4 9h16M7 6.8h.2M9.4 6.8h.2M8 14h8m-2.2-2.2L16 14l-2.2 2.2"/>
              </svg>
            </span>
            <span class="protocol-name"><strong>{{ item.label }}</strong><small>{{ item.detail }}</small></span>
            <span class="id">0{{ item.type }}</span>
          </button>
        </div>
        <Snippet :snippet="active.snippet" :size-samples="sampleYamls" />
      </div>
      <div class="example-note">
        <span class="example-hints">
          <span :aria-hidden="active.type === 3">替换账号、地址和令牌，保留文件中已有的全局配置。</span>
          <span :aria-hidden="active.type !== 3">新版示例仅开放状态和登录查询。请替换账号与令牌。</span>
        </span>
        <a :href="builderLink">自定义这条连接 <span aria-hidden="true">→</span></a>
      </div>
    </section>

    <section class="further" aria-label="更多文档">
      <a v-for="guide of guides" :key="guide.title" :href="withBase(guide.link)">
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path :d="guide.path" /></svg>
        <h3>{{ guide.title }} <span aria-hidden="true">↗</span></h3>
        <p>{{ guide.detail }}</p>
      </a>
    </section>
    <footer>
      <span>ws-plugin · GPL-3.0</span>
      <a :href="withBase('/guide/faq.html')">常见问题</a>
      <a href="https://github.com/XasYer/ws-plugin/issues" target="_blank" rel="noopener noreferrer">反馈问题 ↗</a>
    </footer>
  </main>
</template>

<style scoped>
.landing { width: min(1136px, 100% - 96px); margin: 0 auto; color: var(--vp-c-text-1); }
.intro { display: grid; grid-template-columns: 48% 52%; align-items: center; padding: 52px 0 58px; }
.intro-copy { z-index: 1; min-width: 0; }
.dev-label {
  display: inline-flex; align-items: center; gap: 7px; color: var(--vp-c-brand-1);
  border: 1px solid var(--ws-line); border-radius: 20px; font-weight: 550; font-size: 13px;
  line-height: 26px; padding: 0 11px; background: var(--ws-pale);
}
h1 { font-size: clamp(54px, 5.4vw, 77px); line-height: 1.13; font-weight: 790; letter-spacing: -.045em; margin: 20px 0 18px; }
h1 span { color: var(--vp-c-brand-1); letter-spacing: -.052em; }
.intro p { max-width: 464px; font-size: 18px; line-height: 1.82; color: var(--vp-c-text-2); text-wrap: pretty; }
.intro-actions { display: flex; gap: 14px; margin-top: 30px; }
.intro-actions a { display: inline-flex; gap: 10px; font-size: 15px; font-weight: 620; align-items: center; justify-content: center; padding: 12px 21px; border-radius: 10px; line-height: 22px; transition: background .18s, border-color .18s; }
.intro-actions svg, .protocols svg, .further svg { stroke: currentColor; fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.intro-actions .start { background: var(--vp-c-brand-3); color: var(--ws-on-green); border: 1px solid transparent; }
.intro-actions .start:hover { background: var(--vp-c-brand-2); }
.builder-link { border: 1px solid var(--ws-border); background: var(--vp-c-bg); }
.builder-link:hover { background: var(--ws-pale); border-color: var(--ws-line); }
.bridge { width: 104%; max-width: none; height: auto; justify-self: center; }
.playground { border-top: 1px solid var(--vp-c-divider); padding: 38px 0 52px; }
.section-heading, .example-note { display: flex; justify-content: space-between; align-items: center; gap: 8px 15px; flex-wrap: wrap; }
.section-heading { margin: 0 0 24px; }
h2 { font-size: 26px; letter-spacing: -.025em; font-weight: 680; line-height: 1.4; }
.playground a { display: inline-flex; gap: 9px; color: var(--vp-c-brand-1); font-size: 14px; font-weight: 570; }
.playground a:hover { text-decoration: underline; text-underline-offset: 4px; }
.play-grid { display: grid; grid-template-columns: minmax(326px, 0.78fr) minmax(485px, 1.22fr); gap: 30px; }
.protocols { display: grid; gap: 9px; }
.protocols button { display: flex; align-items: center; text-align: left; gap: 14px; border-radius: 13px; border: 1px solid var(--vp-c-divider); padding: 12px 18px; transition: border-color .16s, background-color .16s; }
.protocols button:hover { border-color: var(--ws-line); }
.protocols button[aria-pressed=true] { background: var(--ws-pale); border-color: var(--ws-selected); }
.direction { background: var(--vp-c-bg-soft); color: var(--vp-c-text-2); display: grid; width: 39px; height: 39px; justify-items: center; align-items: center; border-radius: 10px; }
button[aria-pressed=true] .direction { background: var(--vp-c-brand-3); color: var(--ws-on-green); }
.protocol-name { display: flex; flex-direction: column; gap: 2px; }
.protocol-name strong { font-weight: 650; font-size: 16px; line-height: 1.4; }
.protocol-name small { color: var(--vp-c-text-2); font-size: 13px; line-height: 1.6; }
.id { margin-left: auto; font: 13px var(--vp-font-family-mono); color: var(--vp-c-text-3); }
button[aria-pressed=true] .id, button[aria-pressed=true] strong { color: var(--vp-c-brand-1); }
.example-note { margin-top: 15px; color: var(--vp-c-text-2); font-size: 13px; }
.example-hints { display: grid; min-width: 0; }
.example-hints > span { grid-area: 1 / 1; }
.example-hints > [aria-hidden="true"] { visibility: hidden; }
.further { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 50px; border-top: 1px solid var(--vp-c-divider); padding: 42px 0 53px; }
.further svg { color: var(--vp-c-brand-1); }
.further h3 { font-size: 19px; font-weight: 650; margin: 15px 0 7px; }
.further h3 span { font-size: 16px; margin-left: 4px; color: var(--vp-c-text-3); }
.further p, footer { color: var(--vp-c-text-2); font-size: 14px; }
.further a:hover h3, footer a:hover { color: var(--vp-c-brand-1); }
footer { display: flex; gap: 20px; padding: 24px 0 30px; font-size: 13px; border-top: 1px solid var(--vp-c-divider); }
footer span { margin-right: auto; }
@media (max-width: 990px) {
  .landing { width: calc(100% - 64px); }
  .intro { padding: 48px 0; grid-template-columns: 52% 48%; }
  .intro p { font-size: 16px; }
  .play-grid { grid-template-columns: minmax(260px, .8fr) minmax(0, 1.2fr); gap: 16px; }
  .protocols button { padding: 11px 12px; gap: 10px; }
  .protocol-name small { font-size: 12px; }
  .further { gap: 22px; }
}
@media (max-width: 760px) {
  .landing { width: min(550px, 100% - 40px); }
  .intro { grid-template-columns: 1fr; padding: 34px 0 12px; }
  .intro-copy { text-align: center; }
  .intro h1 { font-size: clamp(44px, 11.5vw, 60px); margin: 16px 0; }
  .intro p { max-width: 370px; margin: auto; font-size: 15px; }
  .intro-actions { justify-content: center; margin-top: 22px; gap: 10px; }
  .intro-actions a { padding: 10px 15px; font-size: 14px; gap: 7px; }
  .bridge { width: min(92%, 365px); margin-top: 6px; }
  .playground { padding: 25px 0 30px; }
  .section-heading { margin-bottom: 17px; }
  .section-heading h2 { font-size: 22px; }
  .playground a { font-size: 13px; }
  .play-grid { grid-template-columns: minmax(0, 1fr); }
  .protocols { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; }
  .protocols button { align-items: stretch; padding: 12px; }
  .direction, .id { display: none; }
  .protocol-name strong { font-size: 14px; }
  .protocol-name small { font-size: 12px; }
  .further { grid-template-columns: 1fr; gap: 24px; padding: 28px 0; }
  .further a { display: grid; grid-template-columns: 32px 1fr; column-gap: 9px; align-items: center; }
  .further svg { grid-row: span 2; }
  .further h3 { margin: 0; font-size: 17px; }
  footer { font-size: 12px; gap: 10px; }
}
</style>
