<script setup>
import { onUnmounted, ref, watch } from 'vue'

const props = defineProps({
  snippet: { type: Object, required: true },
  sizeSamples: { type: Array, default: () => [] }
})
const code = ref(null)
const label = ref('复制')
let timer
const reset = () => {
  clearTimeout(timer)
  label.value = '复制'
}
watch(() => props.snippet.yaml, reset)
onUnmounted(() => clearTimeout(timer))

async function copy () {
  if (!props.snippet.yaml) return
  reset()
  try {
    await navigator.clipboard.writeText(props.snippet.yaml)
    label.value = '已复制'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(code.value)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    label.value = '已选中，请手动复制'
  }
  timer = setTimeout(reset, 2500)
}
</script>

<template>
  <div class="snippet" aria-label="生成的 YAML">
    <div class="snippet-top">
      <div class="file"><span class="file-dot"></span>ws-config.yaml</div>
      <button type="button" :disabled="!snippet.yaml" @click="copy" aria-live="polite">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
          <rect x="8" y="8" width="13" height="13" rx="2" />
          <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1" />
        </svg>
        {{ label }}
      </button>
    </div>
    <pre v-if="snippet.yaml" class="language-yaml-preview" :class="{ 'fit-samples': sizeSamples.length }"
      tabindex="0"><code ref="code"><template v-for="([key, value], i) in snippet.rows" :key="key"><span class="yaml-key">{{ key }}</span>:<span :class="value.startsWith('&quot;') || value.startsWith('[') ? 'yaml-string' : 'yaml-value'">{{ value ? ' ' + value : '' }}</span>{{ i === snippet.rows.length - 1 ? '' : '\n' }}</template></code><code
        v-for="sample in sizeSamples" :key="sample" aria-hidden="true" :data-sample="sample"></code></pre>
    <div v-else class="error" role="alert">{{ snippet.error }}</div>
  </div>
</template>

<style scoped>
.snippet {
  background: #142826; color: #e6f4ef; border-radius: 16px; overflow: hidden;
  min-width: 0; font-family: var(--vp-font-family-mono); font-weight: 450;
  box-shadow: 0 10px 18px -16px #092b2280; border: 1px solid #ffffff14;
}
.snippet-top, .file, .snippet button { display: flex; align-items: center; }
.snippet-top { justify-content: space-between; border-bottom: 1px solid #ffffff1c; background: #ffffff05; padding: 12px 23px; }
.file { font-size: 13px; color: #f3faf7; gap: 10px; }
.file-dot { height: 8px; width: 8px; background: #83eac0; border-radius: 50%; }
.snippet button { gap: 7px; color: #d2e2dc; font-family: var(--vp-font-family-base); font-size: 13px; padding: 4px; }
.snippet button:hover { color: #8cf1bc; }
.snippet button:disabled { opacity: 0.45; cursor: default; }
.snippet pre, .snippet code {
  display: block; background: transparent; margin: 0; padding: 0; color: inherit;
  font-size: 14px; line-height: 1.83; font-family: inherit; white-space: pre; border: none;
}
.snippet pre { padding: 19px 24px 23px; overflow-x: auto; }
/* 所有示例在同一个网格内换行，最高的示例决定高度。伪元素不进入可复制的文本。 */
.snippet pre.fit-samples { display: grid; grid-template-columns: minmax(0, 1fr); }
.snippet .fit-samples code { grid-area: 1 / 1; white-space: pre-wrap; overflow-wrap: anywhere; }
.fit-samples [data-sample] { visibility: hidden; }
.fit-samples [data-sample]::before { content: attr(data-sample); }
.yaml-key { color: #9ce9d6; }
.yaml-value { color: #f6b29b; }
.yaml-string { color: #e2e8ba; }
.error { color: #ffccb6; font-family: var(--vp-font-family-base); padding: 22px; }
@media (max-width: 600px) {
  .snippet-top { padding: 10px 14px; }
  .snippet pre { padding: 14px; }
  .snippet code { font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
}
</style>
