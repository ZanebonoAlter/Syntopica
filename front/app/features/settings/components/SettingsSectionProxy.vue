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
          覆盖订阅源抓取类请求（feed 拉取、正文提取、文章外链图、添加订阅源、发现页检测）。留空=全部直连（重启后仍生效）。
        </p>
      </div>

      <!-- 作用域只读说明（unify-outbound-egress-policy D8）：只解释，不提供任何作用域开关 -->
      <div data-testid="proxy-scope-note" class="text-xs leading-relaxed" style="color: var(--color-text-muted)">
        <p v-if="!proxyConfigured" data-testid="proxy-scope-idle">
          当前未配置代理，全部出站直连。
        </p>
        <template v-else>
          <p class="font-medium" style="color: var(--color-text-secondary)">经代理：</p>
          <p>feed 拉取 · 正文提取 · 文章外链图 · 添加订阅源校验 · 发现页用例检测</p>
          <p class="font-medium mt-2" style="color: var(--color-text-secondary)">始终直连：</p>
          <p>AI 调用（打标/向量/摘要） · 数据增强 · 订阅目录同步 · 内网地址</p>
        </template>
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
