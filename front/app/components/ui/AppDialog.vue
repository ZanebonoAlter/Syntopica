<script lang="ts">
import { computed, shallowReactive } from 'vue'

// Teleport 的 DOM 顺序不一定是 showModal 的顺序。
const openDialogs = shallowReactive<HTMLDialogElement[]>([])
export const activeModal = computed(() => openDialogs.at(-1))
</script>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, provide, shallowRef, type VNode } from 'vue'
import { portalTargetInjectionKey } from '@nuxt/ui/composables/usePortal'
import { DIALOG_SIZES, Z_INDEX, type DialogSize } from './layout-contract'

interface Props {
  modelValue: boolean
  title?: string
  /** 尺寸档（新代码首选）：sm=420 / md=560 / lg=760 / xl=1040，统一受 92vw 约束（standard/frontend/layout.md） */
  size?: DialogSize
  /** @deprecated 存量兼容：自由宽度。新代码禁用，改用 size；仅在未传 size 时生效 */
  width?: string
  closeOnOverlay?: boolean
  closeOnEscape?: boolean
  showClose?: boolean
  /** 保留旧浮层查询所用的层级值；模态框在 top layer 的顺序由浏览器决定 */
  zIndex?: number
  /** 可选语义/初始焦点（默认 false 保持旧行为；仅 matrix reader 等显式 opt-in）。 */
  semanticDialog?: boolean
  /** 语义 dialog 的可访问名称（仅 semanticDialog=true 时读取）。 */
  dialogLabel?: string
}

const props = withDefaults(defineProps<Props>(), {
  size: undefined,
  width: '480px',
  closeOnOverlay: true,
  closeOnEscape: true,
  showClose: true,
  zIndex: Z_INDEX.dialog,
  semanticDialog: false,
  dialogLabel: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

/** size 优先：注入 --dialog-w 档位变量，宽度由 .is-sized 样式 min(var, 92vw) 统一约束；
 *  旧 width 保持原 maxWidth 行为（渲染兼容，新代码禁用） */
const dialogStyle = computed(() => {
  if (props.size) return { '--dialog-w': `${DIALOG_SIZES[props.size]}px` }
  return { maxWidth: props.width }
})

function close() {
  emit('update:modelValue', false)
}

// showModal 会让弹窗外的节点不可交互，USelect 等浮层必须留在当前 dialog 内。
const portalTarget = shallowRef<HTMLElement | boolean>(false)
provide(portalTargetInjectionKey, portalTarget)

let trigger: HTMLElement | null = null
let escapePending = false

// 父组件可能在同一轮更新中先禁用按钮，再挂载 dialog，届时 activeElement 已丢失。
let disabledTrigger: HTMLElement | null = null
function rememberDisabledTrigger(event: FocusEvent) {
  if (!(event.target instanceof HTMLElement) || !event.target.matches(':disabled')) return
  disabledTrigger = event.target
  void nextTick(() => { disabledTrigger = null })
}
onMounted(() => document.addEventListener('focusout', rememberDisabledTrigger))
onBeforeUnmount(() => document.removeEventListener('focusout', rememberDisabledTrigger))

async function restoreFocus(target: HTMLElement, parent: HTMLDialogElement | undefined) {
  await nextTick()
  for (let attempt = 0; attempt < 3; attempt++) {
    // 外层弹窗已把焦点放回内部按钮时，不再把焦点抢回容器。
    if (!target.isConnected || activeModal.value !== parent || target.contains(document.activeElement)) return
    if (!target.matches(':disabled')) {
      target.focus({ preventScroll: true })
      return
    }
    if (attempt < 2) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
}

function onEscape() {
  if (!props.closeOnEscape || escapePending) return
  escapePending = true
  queueMicrotask(() => { escapePending = false })
  close()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
  if (activeModal.value !== portalTarget.value) return
  // 仅尊重到达 document 前已被消费的 Esc；reka-ui 的 window 监听更晚执行。
  // 阻止浏览器再发一次 cancel。
  event.preventDefault()
  onEscape()
}

function openDialog({ el }: VNode) {
  const dialog = el as HTMLDialogElement
  portalTarget.value = dialog
  trigger = disabledTrigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  dialog.showModal()
  openDialogs.push(dialog)
  document.addEventListener('keydown', onKeydown)
  if (props.semanticDialog) dialog.focus({ preventScroll: true })
}

function onDialogUnmounted({ el }: VNode) {
  // Vue 卸载 VNode 时，真实节点可能仍在退场；无过渡或宿主整体卸载时才在这里收尾。
  if (el && !el.isConnected) closeDialog(el as HTMLDialogElement)
}

function closeDialog(element: Element) {
  const dialog = element as HTMLDialogElement
  if (portalTarget.value !== dialog) return
  document.removeEventListener('keydown', onKeydown)
  const wasTop = activeModal.value === dialog
  const index = openDialogs.indexOf(dialog)
  if (index !== -1) openDialogs.splice(index, 1)
  portalTarget.value = false
  dialog.close()
  if (wasTop && trigger) void restoreFocus(trigger, activeModal.value)
  trigger = null
}

function onOverlayClick(event: MouseEvent) {
  if (!props.closeOnOverlay) return
  // ::backdrop 的点击目标也是 dialog，排除点在边框上的情况。
  const { left, right, top, bottom } = (event.currentTarget as HTMLDialogElement).getBoundingClientRect()
  if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) close()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog" @after-leave="closeDialog">
      <dialog
        v-if="modelValue"
        class="app-dialog app-dialog-overlay"
        :class="{ 'is-sized': !!size }"
        :style="[dialogStyle, { zIndex }]"
        :role="semanticDialog ? 'dialog' : undefined"
        :aria-modal="semanticDialog ? 'true' : undefined"
        :aria-label="(semanticDialog && dialogLabel) || title || undefined"
        :tabindex="semanticDialog ? -1 : undefined"
        @vue:mounted="openDialog"
        @vue:unmounted="onDialogUnmounted"
        @cancel.prevent="onEscape"
        @click.self="onOverlayClick"
      >
        <div v-if="title || $slots.header" class="app-dialog__header">
          <slot name="header">
            <h2 class="app-dialog__title">{{ title }}</h2>
          </slot>
          <button v-if="showClose" type="button" class="app-dialog__close" aria-label="关闭" @click="close">✕</button>
        </div>
        <div class="app-dialog__body">
          <slot />
        </div>
        <div v-if="$slots.footer" class="app-dialog__footer">
          <slot name="footer" />
        </div>
      </dialog>
    </Transition>
  </Teleport>
</template>

<style scoped>
.app-dialog::backdrop {
  background: var(--color-bg-overlay);
  backdrop-filter: blur(4px);
  transition: opacity var(--duration-base) ease;
}

.dialog-leave-to::backdrop {
  opacity: 0;
}

@starting-style {
  .app-dialog[open]::backdrop {
    opacity: 0;
  }
}

.app-dialog[open] {
  margin: auto;
  padding: 0;
  max-width: none;
  color: inherit;
  background: var(--color-dialog-bg);
  border: 1px solid var(--color-border-subtle);
  border-radius: 12px;
  box-shadow: var(--shadow-strong);
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 90vw;
}

.app-dialog.is-sized {
  /* 尺寸档：档位宽度与 92vw 取小（standard/frontend/layout.md）；min() 在样式表内由浏览器求值 */
  width: min(var(--dialog-w, 560px), 92vw);
}

.app-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--color-dialog-divider);
  background: var(--color-dialog-header);
}

.app-dialog__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 0;
}

.app-dialog__close {
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}
.app-dialog__close:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-secondary);
}

.app-dialog__body {
  padding: 20px;
  overflow-y: auto;
  flex: 1;
  color: var(--color-text-primary);
}

.app-dialog__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 20px;
  border-top: 1px solid var(--color-dialog-divider);
}

.dialog-enter-active,
.dialog-leave-active {
  transition: transform var(--duration-base) ease, opacity var(--duration-base) ease;
}

.dialog-enter-from,
.dialog-leave-to {
  transform: scale(0.97);
  opacity: 0;
}
</style>
