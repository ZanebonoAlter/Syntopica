<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { onMounted } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import { useDatasources } from '~/composables/useDatasources'

const {
  sources, catalogLoading, catalogError, loadCatalog,
  probing, probeResults, runProbe,
} = useDatasources()

onMounted(loadCatalog)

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
      <div v-if="catalogError" class="p-3 rounded-lg text-sm" style="background: var(--color-error-bg, rgba(196, 47, 60, 0.1)); border: 1px solid var(--color-error-border, rgba(196, 47, 60, 0.25)); color: var(--color-error)">
        {{ catalogError }}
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
          class="p-4 rounded-lg border space-y-2 [overflow-wrap:anywhere] [content-visibility:auto] [contain-intrinsic-size:auto_160px]"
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
            <span class="text-xs" style="color: var(--color-text-secondary)">{{ freqLabel[s.frequency] || s.frequency }}</span>
          </div>
          <p class="text-xs" style="color: var(--color-text-secondary)">{{ s.coverage }}</p>
          <p v-if="s.status === 'disabled' && s.requires_key" class="text-xs" style="color: var(--color-text-secondary)">
            缺少订阅 Key，去
            <NuxtLink class="underline" to="/settings?section=datasources-network&tab=research-data-sources">配置 → 数据源与网络 → 研究数据源</NuxtLink>
            配置
          </p>
          <p v-else-if="s.status === 'disabled'" class="text-xs" style="color: var(--color-text-secondary)">
            {{ s.status_reason }}
          </p>
          <div class="flex items-center justify-between pt-1">
            <span class="text-xs" style="color: var(--color-text-secondary)">滞后：{{ s.typical_lag }}</span>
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
    </template>
  </div>
</template>
