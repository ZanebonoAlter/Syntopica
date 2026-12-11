<script setup lang="ts">
/**
 * 通用右侧抽屉（layout.md 抽屉档：默认 32rem，`max-width: 92vw`）。
 *
 * 约定：
 * - 覆盖式呈现（overlay 不挤压宿主布局），遮罩点击 / Esc / 右上角关闭按钮均可关闭；
 * - 打开期间锁定 body 滚动（窄屏页面态时尤为重要），关闭后恢复原值；
 * - 头部由 `#head` 插槽承载（kicker/title/sub 由调用方决定），关闭按钮与滚动容器由本组件提供；
 * - `#footer` 可选，固定在抽屉底部（动作条不随正文滚动）；
 * - `animated` 开启进出场动效：关闭后先播退场（面板 inert、滚动锁与浮层登记保留），
 *   退场结束才卸载并发出 `closed`；系统开了「减少动效」时退场即时完成。
 *
 * 消费者：`SectionDrawer`（32rem 分区抽屉）。
 */
import { computed, onUnmounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { popOverlay, pushOverlay } from './overlayStack'

const props = withDefaults(defineProps<{
  open: boolean
  /** 无障碍名称（role=dialog 的 aria-label）。 */
  label: string
  /** 抽屉宽度，默认 32rem；窄屏统一压到 92vw。 */
  width?: string
  /** 根节点 data-testid（测试与验收锚点）。 */
  testid?: string
  /** 关闭按钮 data-testid。 */
  closeTestid?: string
  /** 播放进出场动效；默认关闭，开合与从前的 v-if 卸载完全同步。 */
  animated?: boolean
}>(), {
  width: '32rem',
  testid: 'app-drawer',
  closeTestid: 'app-drawer-close',
})

const emit = defineEmits<{
  /** 请求关闭；退场进行中重复触发不会再次发出。 */
  close: []
  /** 抽屉已从页面移除（未开启动效时紧随 close），滚动锁已释放，焦点可以交还触发控件。 */
  closed: []
}>()

const motion = usePreferredReducedMotion()
const animating = computed(() => props.animated && motion.value !== 'reduce')
/**
 * 退场收尾时长，与 main.css 的 `--duration-base` 同值：根节点不跑动画时 Vue 探不到结束，只按这个显式时长卸载。
 * 不靠注释对齐——`primitives-contract.test.ts` 断言两者相等，token 改了守卫会红，届时同步改这里。
 */
const MOTION_MS = 200

let previousOverflow: string | null = null
let overlayPushed = false

function lockScroll(): void {
  if (typeof document === 'undefined') return
  if (previousOverflow !== null) return
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockScroll(): void {
  if (typeof document === 'undefined') return
  if (previousOverflow === null) return
  document.body.style.overflow = previousOverflow
  previousOverflow = null
}

const bodyRef = ref<HTMLElement | null>(null)

function scrollToTop(): void {
  bodyRef.value?.scrollTo({ top: 0 })
}

defineExpose({ scrollToTop })

function requestClose(): void {
  if (props.open) emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  // 上层还有对话框（如组合标签编辑）时，Esc 交给它，避免连抽屉一起关掉丢表单
  const stacked = Array.from(document.querySelectorAll('.app-dialog-overlay'))
    .some((el) => (el as HTMLElement).offsetParent !== null)
  if (stacked) return
  requestClose()
}

function releaseOverlay(): void {
  unlockScroll()
  if (overlayPushed) {
    popOverlay()
    overlayPushed = false
  }
}

function finishClose(): void {
  if (props.open) return
  releaseOverlay()
  emit('closed')
}

watch(() => props.open, (open) => {
  if (typeof window === 'undefined') return
  if (open) {
    window.addEventListener('keydown', onKeydown)
    lockScroll()
    if (!overlayPushed) {
      pushOverlay()
      overlayPushed = true
    }
  } else {
    window.removeEventListener('keydown', onKeydown)
  }
}, { immediate: true })

onUnmounted(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('keydown', onKeydown)
  releaseOverlay()
})
</script>

<template>
  <Teleport to="body">
    <Transition
      name="app-drawer" appear :css="animating" :duration="MOTION_MS"
      @before-leave="el => el.querySelector('.ad-panel')?.setAttribute('inert', '')" @after-leave="finishClose"
    >
      <div v-if="open" class="ad" :data-testid="testid">
        <div class="ad-scrim" aria-hidden="true" @click="requestClose" />
        <aside
          class="ad-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="label"
          :style="{ width }"
        >
          <header class="ad-head">
            <div class="ad-head-main">
              <slot name="head" />
            </div>
            <button
              type="button"
              class="ad-close"
              title="关闭"
              :data-testid="closeTestid"
              @click="requestClose"
            >
              <Icon icon="mdi:close" width="16" />
            </button>
          </header>

          <div ref="bodyRef" class="ad-body">
            <slot />
          </div>

          <footer v-if="$slots.footer" class="ad-foot">
            <slot name="footer" />
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ad {
  position: fixed;
  inset: 0;
  z-index: 60;
  opacity: 1;
}

.ad-scrim {
  position: absolute;
  inset: 0;
  z-index: 60;
  background: var(--color-bg-overlay, rgba(0, 0, 0, 0.45));
}

.ad-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 61;
  max-width: 92vw;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--color-bg-elevated);
  border-left: 1px solid var(--color-border-medium);
  box-shadow: var(--shadow-strong);
  transform: none;
}

@media (prefers-reduced-motion: no-preference) {
  .app-drawer-enter-active { animation: drawer-fade-in var(--duration-base) var(--ease-spring) backwards; }
  .app-drawer-enter-active .ad-panel { animation: drawer-slide-in var(--duration-base) var(--ease-spring) backwards; }
  .app-drawer-leave-active { animation: drawer-fade-out var(--duration-base) var(--ease-standard) both; }
  .app-drawer-leave-active .ad-panel { animation: drawer-slide-out var(--duration-base) var(--ease-standard) both; }
}

@keyframes drawer-fade-in { from { opacity: 0; } }
@keyframes drawer-slide-in { from { transform: translateX(6px); } }
@keyframes drawer-fade-out { to { opacity: 0; } }
@keyframes drawer-slide-out { to { transform: translateX(6px); } }

.ad-head {
  display: flex;
  align-items: flex-start;
  gap: 0.8rem;
  padding: 1.1rem 1.2rem 0.9rem;
  border-bottom: 1px solid var(--color-border-subtle);
}

.ad-head-main {
  flex: 1;
  min-width: 0;
}

.ad-close {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--color-border-medium);
  border-radius: 8px;
  background: none;
  color: var(--color-text-muted);
  cursor: pointer;
}

.ad-close:hover {
  color: var(--color-text-primary);
  background: var(--color-bg-hover);
}

.ad-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1rem 1.2rem 1.4rem;
}

.ad-foot {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.8rem 1.2rem;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
}

@media (max-width: 767.98px) {
  .ad-panel {
    width: 100vw !important;
    max-width: 100vw;
  }
}
</style>
