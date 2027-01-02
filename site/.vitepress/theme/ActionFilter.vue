<script setup>
import { onMounted, ref, watchEffect } from 'vue'

// 索引只有 Markdown 表格一份。静态 HTML、站内搜索和页内筛选共用同一数据源。
const holder = ref(null)
const keywords = ref('')
const group = ref('')
const groups = ref([])
const count = ref(null)

onMounted(() => {
  const rows = Array.from(holder.value.querySelectorAll('tbody tr'), el => ({
    el,
    group: el.cells[1].textContent.trim(),
    text: el.textContent.toLowerCase()
  }))
  groups.value = [...new Set(rows.map(row => row.group))]
  watchEffect(() => {
    const terms = keywords.value.trim().toLowerCase().split(/\s+/)
    let found = 0
    for (const row of rows) {
      const matches = (!group.value || row.group === group.value) && terms.every(term => row.text.includes(term))
      row.el.hidden = !matches
      if (matches) found++
    }
    count.value = found
  })
})
</script>

<template>
  <div class="action-index">
    <div class="action-controls">
      <input v-model="keywords" type="search" placeholder="搜索动作名或用途" aria-label="搜索 API 动作" />
      <select v-model="group" aria-label="筛选动作分类">
        <option value="">全部分类</option>
        <option v-for="name of groups" :key="name">{{ name }}</option>
      </select>
      <span aria-live="polite">{{ count ?? '…' }} 项</span>
    </div>
    <div ref="holder"><slot /></div>
    <button v-if="count === 0" type="button" class="reset-filter" @click="keywords = ''; group = ''">
      没有匹配的动作，点击清空筛选
    </button>
  </div>
</template>

<style scoped>
.action-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.action-controls input { flex: 1 1 220px; min-width: 0; }
.action-controls span { color: var(--vp-c-text-2); font-size: 14px; white-space: nowrap; }
.action-index :deep(tr[hidden]) { display: none; }
.reset-filter { color: var(--vp-c-brand-1); text-align: left; }
@media (min-width: 601px) {
  .action-index :deep(td:nth-child(2)), .action-index :deep(td code) { white-space: nowrap; }
}
@media (max-width: 600px) {
  .action-index :deep(tbody tr:not([hidden])) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 5px 9px;
    padding: 12px;
  }
  .action-index :deep(td::before) { content: none; }
  .action-index :deep(td + td) { margin: 0; }
  .action-index :deep(td:nth-child(2)) { color: var(--vp-c-text-2); font-size: 12px; }
  .action-index :deep(td:last-child) { grid-column: 1 / -1; }
}
</style>
