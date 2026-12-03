<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import { Icon } from '@iconify/vue'
import SchedulerStatusPanel from '~/components/dialog/SchedulerStatusPanel.vue'
import { useAIAdminApi } from '~/api'

// 端点经 aiAdmin 封装（endpoint 不带 /api 前缀，由 apiClient base 拼接；
// restructure-settings-navigation D6 修复：原手写 '/api/settings' 在任何
// apiBase 模式下都会双拼成 /api/api/* 404，导致保存必败且静默显示默认值）。
const { getSettings, saveSettings: saveAISettings } = useAIAdminApi()

const dailyReportTime = ref('21:00')
const savingTime = ref(false)
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const timeError = ref('')

onMounted(async () => {
  const res = await getSettings()
  if (res.success && res.data) {
    const val = res.data.daily_report_time
    if (typeof val === 'string' && val.length > 0) {
      // Strip surrounding quotes if stored as JSON string
      dailyReportTime.value = val.replace(/^"|"$/g, '')
    }
  }
})

async function saveDailyReportTime() {
  savingTime.value = true
  saveStatus.value = 'saving'
  timeError.value = ''

  const res = await saveAISettings({ daily_report_time: dailyReportTime.value })
  savingTime.value = false

  if (res.success) {
    saveStatus.value = 'saved'
  } else {
    timeError.value = res.error || '保存失败'
    saveStatus.value = 'error'
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Daily Report Time Setting -->
    <div class="rounded-xl p-4" style="border: 1px solid var(--color-border-subtle)">
      <div class="flex items-center gap-3 mb-3">
        <Icon icon="mdi:clock-edit-outline" width="20" style="color: var(--color-text-secondary)" />
        <div>
          <h4 class="font-medium text-sm" style="color: var(--color-text-primary)">日报生成时刻</h4>
          <p class="text-xs" style="color: var(--color-text-muted)">设置每日报告自动生成的时间（HH:MM 格式）</p>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <input
          v-model="dailyReportTime"
          type="time"
          class="px-3 py-1.5 text-sm rounded-lg"
          style="border: 1px solid var(--color-border-subtle); background: var(--color-bg-sunken); color: var(--color-text-primary)"
          @input="saveStatus = 'idle'"
        />
        <AppSaveStatus :status="saveStatus" :error="timeError || undefined" @retry="saveDailyReportTime" />
        <AppButton variant="secondary" size="sm" :loading="savingTime" @click="saveDailyReportTime">保存</AppButton>
      </div>
    </div>

    <!-- Scheduler Status Panel -->
    <SchedulerStatusPanel />
  </div>
</template>
