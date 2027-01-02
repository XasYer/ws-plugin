<script setup>
import { computed, ref } from 'vue'

const daily = ref(10000)
const days = ref(7)
const fmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const estimate = computed(() => {
  if (!Number.isSafeInteger(daily.value) || daily.value < 0 || daily.value > 1e9 ||
    !Number.isInteger(days.value) || days.value < 0 || days.value > 36500) return null
  const count = daily.value * (days.value || 30)
  const low = count * 170
  const high = count * 460
  const scale = [1e12, 1e9, 1e6, 1e3, 1].find(unit => low >= unit) || 1
  const unit = { 1: 'B', 1000: 'KB', 1000000: 'MB', 1000000000: 'GB', 1000000000000: 'TB' }[scale]
  return {
    count: fmt.format(count),
    range: fmt.format(low / scale) + ' – ' + fmt.format(high / scale) + ' ' + unit
  }
})
</script>

<template>
  <section class="estimate" aria-label="消息映射占用估算">
    <div class="est-fields">
      <label>每天新增映射（条）<input type="number" min="0" max="1000000000" v-model.number="daily" /></label>
      <label>保留天数（0 表示永久）<input type="number" min="0" max="36500" v-model.number="days" /></label>
    </div>
    <div v-if="estimate" class="estimate-result" aria-live="polite">
      <span>{{ days === 0 ? '永久保留，按每 30 天增量估算' : '按保留窗口估算' }} · {{ estimate.count }} 条</span>
      <strong>{{ estimate.range }}</strong>
    </div>
    <div v-else role="alert">请输入有效整数。每天 0 到 10 亿条，保留 0 到 36500 天。</div>
  </section>
</template>

<style scoped>
.estimate { padding: 20px; background: var(--vp-c-bg-soft); border: 1px solid var(--vp-c-divider); border-radius: 16px; margin: 24px 0; }
.est-fields { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.est-fields label { flex: 1 1 162px; font-size: 14px; font-weight: 550; }
.est-fields input { display: block; width: 100%; margin-top: 4px; font-weight: 450; }
.estimate-result { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 14px; justify-content: space-between; }
.estimate-result strong { font-family: var(--vp-font-family-mono); color: var(--vp-c-brand-1); font-size: 20px; }
</style>
