import { defineConfig } from 'vitepress'
import { buildConsole, serveConsole } from './console.mjs'

const base = '/ws-plugin/'
const repository = 'https://github.com/XasYer/ws-plugin'

// 手机端按行纵向阅读表格。构建时把列名带到单元格，移动端无需再解析 DOM。
function configureMarkdown (md) {
  md.core.ruler.push('ws-docs', ({ tokens }) => {
    let columns = []
    let index = 0
    for (const [i, token] of tokens.entries()) {
      if (token.type === 'table_open') columns = []
      if (token.type === 'tr_open') index = 0
      if (token.type === 'th_open') {
        token.attrSet('scope', 'col')
        columns.push(tokens[i + 1].children.map(child => child.content).join(''))
      }
      if (token.type === 'td_open') token.attrSet('data-label', columns[index++] || '')
      if (token.type === 'heading_open') {
        const title = tokens[i + 1]
        const anchor = title.children?.find(child => child.attrGet('class') === 'header-anchor')
        anchor?.attrSet('aria-label', '跳转到“' + title.content + '”')
      }
    }
  })
}

export default defineConfig({
  lang: 'zh-CN',
  title: 'ws-plugin',
  description: '云崽 OneBot v11 适配插件文档，涵盖 Miao-Yunzai、TRSS-Yunzai、HTTP、WebSocket、多账号路由和 SQLite 数据迁移。',
  base,
  outDir: '../docs',
  vite: { plugins: [serveConsole(base)] },
  buildEnd: buildConsole,
  cleanUrls: false,
  sitemap: { hostname: 'https://xasyer.github.io' + base },
  transformHtml (html, file) {
    // 静态页面随源码一起提交，去掉 VitePress 模板在空行上留下的缩进。
    html = html.replace(/^[ \t]+$/gm, '')
    if (!file.endsWith('404.html')) return html
    // VitePress 的 404 由浏览器渲染。禁用脚本时也要能从任意子目录返回首页。
    const fallback = `<noscript><main style="padding:4rem 2rem;text-align:center">
      <h1>404 · 页面不存在</h1>
      <p><a href="${base}">返回文档首页</a> · <a href="${base}guide/start.html">快速开始</a></p>
    </main></noscript>`
    return html.replace('</body>', fallback + '</body>')
  },
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: base + 'mark.svg' }],
    ['meta', { name: 'theme-color', content: '#087a5b' }]
  ],
  markdown: {
    theme: { light: 'github-light', dark: 'github-dark-default' },
    codeCopyButton: { tooltipText: '复制代码', copiedText: '已复制' },
    config: configureMarkdown
  },
  themeConfig: {
    logo: '/mark.svg',
    siteTitle: 'ws-plugin',
    nav: [
      { text: '指南', link: '/guide/start', activeMatch: '^/guide/' },
      { text: '配置', link: '/config/', activeMatch: '^/config/' },
      { text: 'OneBot v11', link: '/onebot/', activeMatch: '^/onebot/' },
      { text: '存储', link: '/storage', activeMatch: '^/storage' },
      { text: '开发', link: '/development', activeMatch: '^/development' },
      { text: 'API 调试台', link: '/console/', target: '_blank', rel: 'noopener noreferrer' }
    ],
    socialLinks: [{ icon: 'github', link: repository, ariaLabel: '查看 GitHub 仓库' }],
    sidebar: [
      { text: '开始使用', items: [
        { text: '快速开始', link: '/guide/start' },
        { text: '连接配置生成器', link: '/guide/connections' },
        { text: 'HTTP 与 WS 联调', link: '/guide/verify' },
        { text: '使用 API 调试台', link: '/guide/console' },
        { text: '命令速查', link: '/guide/commands' },
        { text: '常见问题', link: '/guide/faq' }
      ] },
      { text: '配置指南', items: [
        { text: '全局设置与继承', link: '/config/' },
        { text: '连接参数与示例', link: '/config/servers' },
        { text: '消息过滤与通知', link: '/config/filters' }
      ] },
      { text: 'OneBot v11', items: [
        { text: 'HTTP 与 WebSocket', link: '/onebot/' },
        { text: '多 Bot 路由与 ID', link: '/onebot/routing' },
        { text: 'API 动作索引', link: '/onebot/actions' },
        { text: '适配器差异', link: '/onebot/adapters' }
      ] },
      { text: '维护与开发', items: [
        { text: 'SQLite 存储与迁移', link: '/storage' },
        { text: '开发与验证', link: '/development' }
      ] }
    ],
    outline: { level: [2, 3], label: '本页目录' },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
          modal: {
            displayDetails: '显示详细内容',
            resetButtonTitle: '清空',
            backButtonTitle: '返回',
            noResultsText: '没有找到相关结果',
            footer: {
              selectText: '打开', selectKeyAriaLabel: '回车',
              navigateText: '切换', navigateUpKeyAriaLabel: '上移', navigateDownKeyAriaLabel: '下移',
              closeText: '关闭', closeKeyAriaLabel: '退出'
            }
          }
        }
      }
    },
    notFound: {
      title: '页面不存在',
      quote: '链接可能已经变更。试试搜索框，或从首页重新选择。',
      linkText: '返回首页',
      linkLabel: '返回文档首页'
    },
    docFooter: { prev: '上一页', next: '下一页' },
    darkModeSwitchLabel: '主题',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    sidebarMenuLabel: '文档目录',
    returnToTopLabel: '回到顶部',
    navMenuLabel: '主导航',
    mobileMenuLabel: '打开导航',
    extraMenuLabel: '更多选项',
    skipToContentLabel: '跳到正文',
    externalLinkIcon: true
  }
})
