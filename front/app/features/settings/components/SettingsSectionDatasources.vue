<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { onMounted, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppInput from '~/components/ui/AppInput.vue'
import AppToggle from '~/components/ui/AppToggle.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import { useDatasources } from '~/composables/useDatasources'

const {
  comtradeEnabled, comtradeApiKey, comtradeApiKeyConfigured, comtradeApiKeyHint,
  comtradeApiKeyVisible, comtradeLoading, comtradeError,
  loadComtrade, saveComtrade,
  fredEnabled, fredApiKey, fredApiKeyConfigured, fredApiKeyHint,
  fredApiKeyVisible, fredLoading, fredError,
  loadFred, saveFred,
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
  loadComtrade()
  loadFred()
})
</script>

<template>
  <div class="space-y-6">
    <div v-if="(comtradeError && !comtradeSaveAttempted) || (fredError && !fredSaveAttempted)" class="p-3 rounded-lg text-sm" style="color: var(--color-error)">
      {{ comtradeError || fredError }}
    </div>

      <!-- Comtrade key 管理 -->
    <div class="p-4 [overflow-wrap:anywhere] rounded-lg border space-y-3" style="border-color: var(--color-border)">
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
          <AppInput
            :type="comtradeApiKeyVisible ? 'text' : 'password'"
            v-model="comtradeApiKey"
            class="[&>input]:pr-10"
            :placeholder="comtradeApiKeyConfigured ? `已配置（末 4 位 ${comtradeApiKeyHint}），留空保持不变` : 'comtrade primary key'"
            @update:model-value="comtradeSaveStatus = 'idle'"
          />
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
      <div class="flex flex-wrap items-center justify-end gap-3">
        <AppSaveStatus :status="comtradeSaveStatus" :error="comtradeError || undefined" @retry="saveComtradeConfig" />
        <AppButton :loading="comtradeLoading" @click="saveComtradeConfig">保存设置</AppButton>
      </div>
    </div>

    <!-- FRED key 管理（add-fast-frequency-datasources：同款模式） -->
    <div class="p-4 [overflow-wrap:anywhere] rounded-lg border space-y-3" style="border-color: var(--color-border)">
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
          <AppInput
            :type="fredApiKeyVisible ? 'text' : 'password'"
            v-model="fredApiKey"
            class="[&>input]:pr-10"
            :placeholder="fredApiKeyConfigured ? `已配置（末 4 位 ${fredApiKeyHint}），留空保持不变` : 'fred api key'"
            @update:model-value="fredSaveStatus = 'idle'"
          />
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
      <div class="flex flex-wrap items-center justify-end gap-3">
        <AppSaveStatus :status="fredSaveStatus" :error="fredError || undefined" @retry="saveFredConfig" />
        <AppButton :loading="fredLoading" @click="saveFredConfig">保存设置</AppButton>
      </div>
    </div>
  </div>
</template>
