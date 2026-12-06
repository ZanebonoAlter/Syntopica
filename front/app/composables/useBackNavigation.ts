/**
 * 返回键判据（rework-home-map-content-first 1.6）：有来源回上一处，无来源回各自默认家。
 *
 * 判据取 vue-router 维护的 `history.state.back`（应用内上一处的 fullPath）：
 * - 有值 → `router.back()`，把历史栈真正回退一格，不额外压栈
 * - 无值（直接打开 / 刷新后无来源 / 外链进入 / 新标签页）→ 去 `defaultHome`
 *
 * 不用 `document.referrer` 猜来源：referrer 带外站地址、且 SPA 内部跳转时不更新，
 * 会把「外链进来」误判成「有来源」。SSR 期间没有 history，首帧按「无来源」渲染
 * （href = defaultHome），挂载后再按真实历史校正，不会与 hydration 结果打架。
 *
 * 用法：`:href` 只作可读地址（中键 / 复制链接），点击一律走 `goBack`。
 * 带修饰键的点击（Ctrl / ⌘ / Shift / Alt）不拦，让浏览器按原生链接开新标签。
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Router } from 'vue-router'

export function useBackNavigation(defaultHome: string) {
  // 单测会直接挂载组件而不装 router，此时 useRouter() 返回 undefined——按「无来源」处理。
  const router = useRouter() as Router | undefined

  /** 应用内上一处的 fullPath；空串 = 无来源 */
  const previous = ref('')

  onMounted(() => {
    const state = router?.options?.history?.state as { back?: unknown } | undefined
    previous.value = typeof state?.back === 'string' ? state.back : ''
  })

  const hasSource = computed(() => previous.value !== '')
  const href = computed(() => previous.value || defaultHome)

  function goBack(event?: MouseEvent) {
    // 带修饰键 / 非主键：交给浏览器（新标签页打开上一处或默认家），不拦
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return
    event?.preventDefault()
    if (!router) return
    if (previous.value) router.back()
    else void router.push(defaultHome)
  }

  return { hasSource, href, goBack }
}
