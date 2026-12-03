<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { onMounted, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import { useProxyConfig } from '~/composables/useProxyConfig'

const {
  proxyUrl, proxyConfigured, proxyLoading,
  proxyError, proxySuccess,
  loadProxySettings, saveProxySettings,
} = useProxyConfig()

const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const saveAttempted = ref(false)

async function save() {
  saveAttempted.value = true
  saveStatus.value = 'saving'
  await saveProxySettings()
  saveStatus.value = proxyError.value ? 'error' : 'saved'
}

function clearProxy() {
  proxyUrl.value = ''
  saveStatus.value = 'idle'
}

onMounted(() => {
  loadProxySettings()
})
</script>

<template>
  <div class="space-y-6">
    <div v-if="proxyLoading && !proxyUrl && !proxyConfigured" class="flex items-center justify-center py-12">
      <Icon icon="mdi:loading" width="48" height="48" class="animate-spin" style="color: var(--color-link)" />
    </div>
    <template v-else>
      <div v-if="proxySuccess && !saveAttempted" class="p-3 rounded-lg text-sm" style="background: var(--color-success-bg, rgba(61, 138, 74, 0.1)); border: 1px solid var(--color-success-border, rgba(61, 138, 74, 0.25)); color: var(--color-success)">
        {{ proxySuccess }}
      </div>
      <div v-if="proxyError && !saveAttempted" class="p-3 rounded-lg text-sm" style="background: var(--color-error-bg, rgba(196, 47, 60, 0.1)); border: 1px solid var(--color-error-border, rgba(196, 47, 60, 0.25)); color: var(--color-error)">
        {{ proxyError }}
      </div>

      <div>
        <h3 class="font-semibold" style="color: var(--color-text-primary)">出站代理</h3>
        <p class="text-sm mt-0.5" style="color: var(--color-text-secondary)">
          feed 抓取、Firecrawl、LLM 等所有外部请求经此代理转发。留空=直连（重启后仍生效）。
        </p>
      </div>

      <div>
        <label class="block text-sm font-medium mb-1" style="color: var(--color-text-secondary)">代理地址</label>
        <input
          :value="proxyUrl"
          type="text"
          class="w-full px-3 py-2 rounded-lg text-sm input"
          placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
          @input="proxyUrl = ($event.target as HTMLInputElement).value; saveStatus = 'idle'"
        />
        <p class="text-xs mt-1.5" style="color: var(--color-text-muted)">
          支持协议：<code>http</code> / <code>https</code> / <code>socks5</code>，保存后即时生效。
          <AppButton
            v-if="proxyConfigured"
            variant="ghost"
            size="sm"
            class="ml-2 underline"
            @click="clearProxy"
          >
            清除代理
          </AppButton>
          <span v-if="proxyConfigured" class="ml-2" style="color: var(--color-success)">● 已启用</span>
        </p>
      </div>

      <div class="flex items-center justify-end gap-3">
        <AppSaveStatus :status="saveStatus" :error="proxyError || undefined" @retry="save" />
        <AppButton :loading="proxyLoading && saveAttempted" @click="save">保存设置</AppButton>
      </div>
    </template>
  </div>
</template>
