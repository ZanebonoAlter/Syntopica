import { apiClient } from './client'
import type {
  ApiResponse,
  AIModel,
  AIModelCatalogLookupResponse,
  AIModelTestData,
  AIModelUpdateRequest,
  AIRoute,
  AIVendor,
  AIVendorCreateResult,
  AIVendorUpsertRequest,
  AIHealthSnapshot,
  AIHealthReprobeResult,
  DegradationReport,
  EmbeddingDimensionInfo,
  RouteSaveRequest,
  VendorDeleteResult,
  VendorModelsRefreshResult,
} from '~/types'

/**
 * AI 管理端点（ai-provider-model-overhaul D7：vendor/model/route 三层 + 观测，
 * 旧 /ai/providers* 端点原子删除，无兼容窗口。字段对齐
 * backend-go/internal/admin/handler/ai_handler.go）
 */

/** 测试连接响应 data（成功时 message 带「共 N 个可用模型」） */
interface VendorTestResult {
  models: string[]
}

/** 成功调用记录模式（ai-logging「成功调用记录模式开关」）：off 仅记失败与降级 / sampled 每 10 条取 1 / all 全记 */
export type AICallLogSuccessMode = 'off' | 'sampled' | 'all'

/** GET/POST /ai/settings 的载荷：其余字段仍按未知透传（normalizeSettings 自行取名） */
export type AISettingsData = Record<string, unknown> & {
  ai_call_log_success_mode?: AICallLogSuccessMode
}

export function useAIAdminApi() {
  async function getSettings(): Promise<ApiResponse<AISettingsData>> {
    return apiClient.get('/ai/settings')
  }

  async function saveSettings(data: {
    base_url?: string
    api_key?: string
    model?: string
    /** 日报生成时刻（HH:MM，restructure-settings-navigation D6：定时任务面板复用本端点） */
    daily_report_time?: string
    /** 成功调用记录模式：非法值后端 400；保存成功后 30 秒内全局生效 */
    ai_call_log_success_mode?: AICallLogSuccessMode
  }): Promise<ApiResponse<void>> {
    return apiClient.post('/ai/settings', data)
  }

  // ---- Vendor ----

  async function listVendors(): Promise<ApiResponse<AIVendor[]>> {
    return apiClient.get('/ai/vendors')
  }

  async function createVendor(data: AIVendorUpsertRequest): Promise<ApiResponse<AIVendorCreateResult>> {
    return apiClient.post('/ai/vendors', data)
  }

  async function updateVendor(id: number, data: AIVendorUpsertRequest): Promise<ApiResponse<{ id: number }>> {
    return apiClient.put(`/ai/vendors/${id}`, data)
  }

  async function deleteVendor(id: number): Promise<ApiResponse<VendorDeleteResult>> {
    return apiClient.delete(`/ai/vendors/${id}`)
  }

  async function refreshVendorModels(id: number): Promise<ApiResponse<VendorModelsRefreshResult>> {
    return apiClient.post(`/ai/vendors/${id}/models/refresh`)
  }

  /** 按已保存配置（含库内密钥）测试连通性；失败为业务结果（success=false + error） */
  async function testVendor(id: number): Promise<ApiResponse<VendorTestResult>> {
    return apiClient.post(`/ai/vendors/${id}/test`)
  }

  /** 未保存表单的内联测试：不走库、不落库，base_url 必填 */
  async function testVendorInline(data: {
    base_url: string
    api_key?: string
    provider_type?: string
    timeout_seconds?: number
  }): Promise<ApiResponse<VendorTestResult>> {
    return apiClient.post('/ai/vendors/test', data)
  }

  // ---- Model ----

  async function listModels(): Promise<ApiResponse<AIModel[]>> {
    return apiClient.get('/ai/models')
  }

  async function updateModel(id: number, data: AIModelUpdateRequest): Promise<ApiResponse<AIModel>> {
    return apiClient.put(`/ai/models/${id}`, data)
  }

  /** 模型级连通性测试（业务失败 HTTP 200 + success=false） */
  async function testModel(id: number): Promise<ApiResponse<AIModelTestData>> {
    return apiClient.post(`/ai/models/${id}/test`)
  }

  /** 按模型名（可选供应商名）查询 models.dev 目录元数据；未命中/上游不可达仍 200 */
  async function lookupModelMetadata(model: string, vendor?: string): Promise<AIModelCatalogLookupResponse> {
    const query = apiClient.buildQueryParams({ model, vendor: vendor || undefined })
    return apiClient.get(`/ai/model-catalog/lookup${query ? `?${query}` : ''}`) as Promise<AIModelCatalogLookupResponse>
  }

  // ---- Route ----

  async function listRoutes(): Promise<ApiResponse<AIRoute[]>> {
    return apiClient.get('/ai/routes')
  }

  async function saveRoute(capability: string, data: RouteSaveRequest): Promise<ApiResponse<void>> {
    return apiClient.put(`/ai/routes/${encodeURIComponent(capability)}`, data)
  }

  // ---- Observability ----

  async function getDegradations(window: '24h' | '7d', capability?: string): Promise<ApiResponse<DegradationReport>> {
    const query = apiClient.buildQueryParams({ window, capability: capability || undefined })
    return apiClient.get(`/ai/observability/degradations${query ? `?${query}` : ''}`)
  }

  async function getEmbeddingDimension(): Promise<ApiResponse<EmbeddingDimensionInfo>> {
    return apiClient.get('/ai/embedding-dimension')
  }

  // ---- Health ----

  async function getHealth(): Promise<ApiResponse<AIHealthSnapshot>> {
    return apiClient.get('/ai/health')
  }

  async function reprobeHealth(): Promise<ApiResponse<AIHealthReprobeResult>> {
    return apiClient.post('/ai/health/reprobe')
  }

  async function setAutoStartModels(enabled: boolean): Promise<ApiResponse<{ enabled: boolean }>> {
    return apiClient.put('/ai/health/auto-start-models', { enabled })
  }

  return {
    getSettings,
    saveSettings,
    listVendors,
    createVendor,
    updateVendor,
    deleteVendor,
    refreshVendorModels,
    testVendor,
    testVendorInline,
    listModels,
    updateModel,
    testModel,
    lookupModelMetadata,
    listRoutes,
    saveRoute,
    getDegradations,
    getEmbeddingDimension,
    getHealth,
    reprobeHealth,
    setAutoStartModels,
  }
}
