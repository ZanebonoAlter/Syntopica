import { computed, getCurrentInstance } from 'vue'

/**
 * 把调用方组件的 scoped 样式作用域属性（`data-v-xxx`）显式转发到外壳的根元素。
 *
 * 为什么需要：外壳根节点是库组件（`UButton` / `USelect` / …），Vue 的 scopeId 传播在
 * 「根节点再包一层库组件 + 该库组件走 reka Primitive 克隆」这条链路上会断（2026-12-03
 * 实机：设置侧栏选中态、订阅源分组行、工具栏按钮的 scoped 规则全部命中不到元素，
 * 表现为「选中没高亮、hover 没反馈、分组标题挤成一行」）。
 *
 * 用法：外壳根元素上 `v-bind="scopeAttrs"`。只要调用方写了 `class="页面__xxx"`，
 * 其 scoped 规则就能重新命中（`[data-v-xxx]` 只判存在，值无关）。
 */
export function useScopeAttrs() {
  const instance = getCurrentInstance()
  return computed<Record<string, string>>(() => {
    const vnode = instance?.vnode as { scopeId?: string | null, slotScopeIds?: string[] | null } | undefined
    const ids = new Set<string>()
    if (vnode?.scopeId) ids.add(vnode.scopeId)
    for (const id of vnode?.slotScopeIds ?? []) ids.add(id)
    const instanceScopeId = (instance?.type as { __scopeId?: string } | undefined)?.__scopeId
    if (instanceScopeId) ids.add(instanceScopeId)
    return Object.fromEntries([...ids].map(id => [id, '']))
  })
}
