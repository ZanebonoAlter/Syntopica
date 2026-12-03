<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { onMounted, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import { useDatasources } from '~/composables/useDatasources'

const {
  sources, catalogLoading, catalogError, loadCatalog,
  comtradeEnabled, comtradeApiKey, comtradeApiKeyConfigured, comtradeApiKeyHint,
  comtradeApiKeyVisible, comtradeLoading, comtradeError,
  loadComtrade, saveComtrade,
  fredEnabled, fredApiKey, fredApiKeyConfigured, fredApiKeyHint,
  fredApiKeyVisible, fredLoading, fredError,
  loadFred, saveFred,
  probing, probeResults, runProbe,
} = useDatasources()

const comtradeSaveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const fredSaveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const comtradeSaveAttempted = ref(false)
const fredSaveAttempted = ref(false)

async function saveComtradeConfig() {
  comtradeSaveAttempted.value = true
  comtradeSaveStatus.value = 'saving'
  await saveComtrade()
  comtradeSaveStatus.value = comtradeError.value ? 'error' : 'saved'
}

async function saveFredConfig() {
  fredSaveAttempted.value = true
  fredSaveStatus.value = 'saving'
  await saveFred()
  fredSaveStatus.value = fredError.value ? 'error' : 'saved'
}

onMounted(() => {
  loadCatalog()
  loadComtrade()
  loadFred()
})

const freqLabel: Record<string, string> = {
  weekly: '周度',
  monthly: '月度',
  'monthly+annual': '月度+年度',
  annual: '年度',
  daily: '日度',
}
</script>

<template>
  <div class="space-y-6">
    <div v-if="catalogLoading && sources.length === 0" class="flex items-center justify-center py-12">
      <Icon icon="mdi:loading" width="48" height="48" class="animate-spin" style="color: var(--color-link)" />
    </div>
    <template v-else>
      <div v-if="catalogError || (comtradeError && !comtradeSaveAttempted) || (fredError && !fredSaveAttempted)" class="p-3 rounded-lg text-sm" style="background: var(--color-error-bg, rgba(196, 47, 60, 0.1)); border: 1px solid var(--color-error-border, rgba(196, 47, 60, 0.25)); color: var(--color-error)">
        {{ comtradeError || fredError || catalogError }}
      </div>

      <div>
        <h3 class="font-semibold" style="color: var(--color-text-primary)">研究数据源</h3>
        <p class="text-sm mt-0.5" style="color: var(--color-text-secondary)">
          官方数据取数源（量：库存/贸易/宏观；价：日度行情；事件：新闻热度），供研究分析使用；EIA / JODI / WDI / Yahoo / GDELT 匿名可用
        </p>
      </div>

      <!-- 七源状态列表（数据驱动：目录扩容自动多卡） -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          v-for="s in sources" :key="s.code"
          class="p-4 rounded-lg border space-y-2"
          style="border-color: var(--color-border)"
        >
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span
                class="inline-block w-2 h-2 rounded-full"
                :style="{ background: s.status === 'enabled' ? 'var(--color-success)' : 'var(--color-text-muted)' }"
              />
              <span class="text-sm font-medium" style="color: var(--color-text-primary)">{{ s.name }}</span>
            </div>
            <span class="text-xs" style="color: var(--color-text-muted)">{{ freqLabel[s.frequency] || s.frequency }}</span>
          </div>
          <p class="text-xs" style="color: var(--color-text-secondary)">{{ s.coverage }}</p>
          <p v-if="s.status === 'disabled'" class="text-xs" style="color: var(--color-error)">
            {{ s.status_reason || '未配置订阅 key' }}
          </p>
          <div class="flex items-center justify-between pt-1">
            <span class="text-xs" style="color: var(--color-text-muted)">滞后：{{ s.typical_lag }}</span>
            <AppButton
              variant="secondary"
              size="sm"
              :loading="probing[s.code]"
              @click="runProbe(s.code)"
            >
              测试连通
            </AppButton>
          </div>
          <p
            v-if="probeResults[s.code]"
            class="text-xs"
            :style="{ color: probeResults[s.code]!.ok ? 'var(--color-success)' : 'var(--color-error)' }"
          >
            {{ probeResults[s.code]!.text }}
          </p>
        </div>
      </div>

      <!-- Comtrade key 管理 -->
      <div class="p-4 rounded-lg border space-y-3" style="border-color: var(--color-border)">
        <div class="flex items-center justify-between">
          <div>
            <h4 class="text-sm font-medium" style="color: var(--color-text-primary)">UN Comtrade 订阅 Key</h4>
            <p class="text-xs mt-0.5" style="color: var(--color-text-secondary)">
              免费档 500 次/天；在 comtradedeveloper.un.org 订阅 Free APIs 获取；界面配置即时生效，环境变量作兜底
            </p>
          </div>
          <AppToggle v-model="comtradeEnabled" aria-label="启用 UN Comtrade" @update:model-value="comtradeSaveStatus = 'idle'" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">API Key</label>
          <div class="relative">
            <input
              :type="comtradeApiKeyVisible ? 'text' : 'password'"
              v-model="comtradeApiKey"
              class="w-full px-3 py-2 rounded-lg text-sm pr-10 input"
              :placeholder="comtradeApiKeyConfigured ? `已配置（末 4 位 ${comtradeApiKeyHint}），留空保持不变` : 'comtrade primary key'"
              @input="comtradeSaveStatus = 'idle'"
            >
            <AppButton
              variant="ghost"
              size="sm"
              class="absolute right-2 top-1/2 -translate-y-1/2"
              :aria-label="comtradeApiKeyVisible ? '隐藏 Comtrade API Key' : '显示 Comtrade API Key'"
              @click="comtradeApiKeyVisible = !comtradeApiKeyVisible"
            >
              <Icon :icon="comtradeApiKeyVisible ? 'mdi:eye-off' : 'mdi:eye'" width="18" />
            </AppButton>
          </div>
          <p v-if="comtradeApiKeyConfigured" class="text-xs mt-1" style="color: var(--color-text-muted)">
            当前已配置 Key，留空保存不修改；输入新值则覆盖
          </p>
        </div>
        <div class="flex items-center justify-end gap-3">
          <AppSaveStatus :status="comtradeSaveStatus" :error="comtradeError || undefined" @retry="saveComtradeConfig" />
          <AppButton :loading="comtradeLoading" @click="saveComtradeConfig">保存设置</AppButton>
        </div>
      </div>

      <!-- FRED key 管理（add-fast-frequency-datasources：同款模式） -->
      <div class="p-4 rounded-lg border space-y-3" style="border-color: var(--color-border)">
        <div class="flex items-center justify-between">
          <div>
            <h4 class="text-sm font-medium" style="color: var(--color-text-primary)">FRED API Key</h4>
            <p class="text-xs mt-0.5" style="color: var(--color-text-secondary)">
              免费 key；在 stlouisfed.org 注册获取（1 分钟）；界面配置即时生效，环境变量 FRED_API_KEY 作兜底
            </p>
          </div>
          <AppToggle v-model="fredEnabled" aria-label="启用 FRED" @update:model-value="fredSaveStatus = 'idle'" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">API Key</label>
          <div class="relative">
            <input
              :type="fredApiKeyVisible ? 'text' : 'password'"
              v-model="fredApiKey"
              class="w-full px-3 py-2 rounded-lg text-sm pr-10 input"
              :placeholder="fredApiKeyConfigured ? `已配置（末 4 位 ${fredApiKeyHint}），留空保持不变` : 'fred api key'"
              @input="fredSaveStatus = 'idle'"
            >
            <AppButton
              variant="ghost"
              size="sm"
              class="absolute right-2 top-1/2 -translate-y-1/2"
              :aria-label="fredApiKeyVisible ? '隐藏 FRED API Key' : '显示 FRED API Key'"
              @click="fredApiKeyVisible = !fredApiKeyVisible"
            >
              <Icon :icon="fredApiKeyVisible ? 'mdi:eye-off' : 'mdi:eye'" width="18" />
            </AppButton>
          </div>
          <p v-if="fredApiKeyConfigured" class="text-xs mt-1" style="color: var(--color-text-muted)">
            当前已配置 Key，留空保存不修改；输入新值则覆盖
          </p>
        </div>
        <div class="flex items-center justify-end gap-3">
          <AppSaveStatus :status="fredSaveStatus" :error="fredError || undefined" @retry="saveFredConfig" />
          <AppButton :loading="fredLoading" @click="saveFredConfig">保存设置</AppButton>
        </div>
      </div>
    </template>
  </div>
</template>
