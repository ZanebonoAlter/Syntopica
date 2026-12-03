<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import AppSelect from '~/components/ui/AppSelect.vue'
import { useFirecrawlConfig } from '~/composables/useFirecrawlConfig'

const {
  firecrawlEnabled, firecrawlApiUrl, firecrawlApiKey, firecrawlMode,
  firecrawlTimeout, firecrawlMaxContentLength, firecrawlApiKeyVisible, firecrawlLoading,
  firecrawlError,
  loadFirecrawlSettings, saveFirecrawlSettings,
} = useFirecrawlConfig()

const hasSaved = ref(false)
const hasAttemptedSave = ref(false)
const saveStatus = computed(() => {
  if (firecrawlLoading.value && hasAttemptedSave.value) return 'saving' as const
  if (firecrawlError.value) return 'error' as const
  if (hasSaved.value) return 'saved' as const
  return 'idle' as const
})

watch(
  [firecrawlEnabled, firecrawlApiUrl, firecrawlApiKey, firecrawlMode, firecrawlTimeout, firecrawlMaxContentLength],
  () => {
    hasSaved.value = false
    if (hasAttemptedSave.value) firecrawlError.value = null
  },
)

async function save() {
  hasAttemptedSave.value = true
  hasSaved.value = false
  await saveFirecrawlSettings()
  if (!firecrawlError.value) hasSaved.value = true
}

onMounted(() => {
  loadFirecrawlSettings()
})
</script>

<template>
  <div class="space-y-6">
    <div v-if="firecrawlLoading && !firecrawlEnabled && !firecrawlApiUrl" class="flex items-center justify-center py-12">
      <Icon icon="mdi:loading" width="48" height="48" class="animate-spin" style="color: var(--color-link)" />
    </div>
    <template v-else>
      <div v-if="firecrawlError && !hasAttemptedSave" class="p-3 rounded-lg text-sm" style="background: var(--color-error-bg, rgba(196, 47, 60, 0.1)); border: 1px solid var(--color-error-border, rgba(196, 47, 60, 0.25)); color: var(--color-error)">
        {{ firecrawlError }}
      </div>

      <div class="flex items-center justify-between">
        <div>
          <h3 class="font-semibold" style="color: var(--color-text-primary)">Firecrawl 爬虫</h3>
          <p class="text-sm mt-0.5" style="color: var(--color-text-secondary)">使用 Firecrawl 获取文章正文内容以提高阅读体验</p>
        </div>
        <AppToggle v-model="firecrawlEnabled" aria-label="启用 Firecrawl 爬虫" />
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">API URL</label>
          <input
            :value="firecrawlApiUrl"
            type="text"
            class="w-full px-3 py-2 rounded-lg text-sm input"
            placeholder="http://localhost:11235"
            @input="firecrawlApiUrl = ($event.target as HTMLInputElement).value"
          />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">
            API Key
            <span style="color: var(--color-text-muted)">（可选）</span>
          </label>
          <div class="relative">
            <input
              :type="firecrawlApiKeyVisible ? 'text' : 'password'"
              :value="firecrawlApiKey"
              class="w-full px-3 py-2 rounded-lg text-sm pr-10 input"
              placeholder="fkc-..."
              @input="firecrawlApiKey = ($event.target as HTMLInputElement).value"
            />
            <AppButton
              variant="ghost"
              size="sm"
              class="absolute right-2 top-1/2 -translate-y-1/2 hover:opacity-80"
              style="color: var(--color-text-muted)"
              :aria-label="firecrawlApiKeyVisible ? '隐藏 API Key' : '显示 API Key'"
              @click="firecrawlApiKeyVisible = !firecrawlApiKeyVisible"
            >
              <Icon :icon="firecrawlApiKeyVisible ? 'mdi:eye-off' : 'mdi:eye'" width="18" />
            </AppButton>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">爬取模式</label>
          <AppSelect
            v-model="firecrawlMode"
            class="w-full px-3 py-2 rounded-lg text-sm input"
            :items="[{ label: '爬取（scrape）', value: 'scrape' }, { label: '抓取（crawl）', value: 'crawl' }]"
            aria-label="爬取模式"
          />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">超时时间（秒）</label>
          <input
            :value="firecrawlTimeout"
            type="number"
            min="10"
            max="300"
            class="w-full px-3 py-2 rounded-lg text-sm input"
            @input="firecrawlTimeout = Number(($event.target as HTMLInputElement).value)"
          />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">最大内容长度</label>
          <input
            :value="firecrawlMaxContentLength"
            type="number"
            min="1000"
            max="500000"
            step="5000"
            class="w-full px-3 py-2 rounded-lg text-sm input"
            @input="firecrawlMaxContentLength = Number(($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>

      <div class="flex items-center justify-end gap-3">
        <AppSaveStatus
          :status="hasAttemptedSave ? saveStatus : 'idle'"
          :error="firecrawlError ?? undefined"
          @retry="save"
        />
        <AppButton
          :loading="firecrawlLoading"
          :disabled="firecrawlLoading"
          @click="save"
        >
          保存设置
        </AppButton>
      </div>
    </template>
  </div>
</template>
