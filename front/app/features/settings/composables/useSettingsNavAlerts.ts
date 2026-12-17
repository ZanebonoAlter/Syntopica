import { computed, ref } from 'vue'
import { useAIAdminApi } from '~/api'
import { routeTiers } from '~/features/ai/composables/useAIRoutes'
import type { AIModel, AIRoute } from '~/types'

/** 设置左导航红点（静态未配置口径；仅这两项会亮） */
export interface SettingsNavAlertMap {
  'ai-providers': boolean
  'capability-routes': boolean
}

const NO_ALERTS: SettingsNavAlertMap = {
  'ai-providers': false,
  'capability-routes': false,
}

/** 必填（embedding / topic_tagging）+ 关键（digest_polish）分档来自 useAIRoutes.routeTiers 单一来源 */
export const ALERT_CAPABILITIES: string[] = routeTiers
  .filter(tier => tier.key === 'required' || tier.key === 'critical')
  .flatMap(tier => [...tier.capabilities])

/**
 * 设置侧栏未配置红点（rework-ai-model-manager-and-nav-badges design D5/D6）：
 * - ai-providers：GET /ai/models 没有任何 usable=true 的模型
 * - capability-routes：必填/关键能力任一在 GET /ai/routes 中绑定为空
 * 加载中或任一请求失败 fail-open（两项都不亮，避免误报）；不探测实时健康。
 */
export function useSettingsNavAlerts() {
  const alerts = ref<SettingsNavAlertMap>({ ...NO_ALERTS })
  const loading = ref(false)
  const error = ref<string | null>(null)
  let requestSeq = 0

  function reset() {
    alerts.value = { ...NO_ALERTS }
  }

  function computeAlerts(models: AIModel[], routes: AIRoute[]): SettingsNavAlertMap {
    const routeByCapability = new Map(routes.map(route => [route.capability, route]))
    const aiProviders = !models.some(model => model.usable === true)
    const capabilityRoutes = ALERT_CAPABILITIES.some((capability) => {
      const route = routeByCapability.get(capability)
      return !route || (route.route_models?.length ?? 0) === 0
    })
    return { 'ai-providers': aiProviders, 'capability-routes': capabilityRoutes }
  }

  async function refresh(): Promise<void> {
    const seq = ++requestSeq
    loading.value = true
    error.value = null
    reset()
    try {
      const api = useAIAdminApi()
      const [modelsRes, routesRes] = await Promise.all([api.listModels(), api.listRoutes()])
      if (seq !== requestSeq) return
      if (!modelsRes.success || !Array.isArray(modelsRes.data)
        || !routesRes.success || !Array.isArray(routesRes.data)) {
        error.value = '导航未配置状态加载失败'
        reset()
        return
      }
      alerts.value = computeAlerts(modelsRes.data, routesRes.data)
    } catch {
      if (seq !== requestSeq) return
      error.value = '导航未配置状态加载失败'
      reset()
    } finally {
      if (seq === requestSeq) loading.value = false
    }
  }

  /** 加载中恒为 false（fail-open 展示口径） */
  const visibleAlerts = computed<SettingsNavAlertMap>(() =>
    loading.value || error.value ? { ...NO_ALERTS } : alerts.value)

  return { alerts: visibleAlerts, loading, error, refresh }
}
