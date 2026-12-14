<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AppButton from '~/components/ui/AppButton.vue'
import AppSaveStatus from '~/components/ui/AppSaveStatus.vue'
import { Icon } from '@iconify/vue'
import AppInput from '~/components/ui/AppInput.vue'
import { useSchedulerStatus } from '~/composables/useSchedulerStatus'
import { useAIAdminApi } from '~/api'

const { schedulerStatuses, scheduleTimeLoading, schedulerSuccess, schedulerError, loadSchedulersStatus, updateScheduleTime } = useSchedulerStatus()
const boardTime = ref('')
const { getSettings, saveSettings: saveAISettings } = useAIAdminApi()

const dailyReportTime = ref('')
const loadingTime = ref(true)
const savingTime = ref(false)
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const timeError = ref('')

onMounted(async () => {
  await loadSchedulersStatus()
  boardTime.value = schedulerStatuses.value.find(job => job.name === 'board_upgrade_suggest')?.schedule_time ?? ''
})

onMounted(async () => {
  const res = await getSettings()
  loadingTime.value = false
  if (res.success && res.data) {
    const val = res.data.daily_report_time
    if (typeof val === 'string' && val.length > 0) {
      dailyReportTime.value = val.replace(/^"|"$/g, '')
    }
  } else {
    timeError.value = res.error || '读取日报生成时刻失败'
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
    <div class="rounded-xl p-4" style="border: 1px solid var(--color-border-subtle)">
      <div class="flex items-center gap-3 mb-3">
        <Icon icon="mdi:clock-edit-outline" width="20" style="color: var(--color-text-secondary)" />
        <div>
          <h4 class="font-medium text-sm" style="color: var(--color-text-primary)">日报生成时刻</h4>
          <p class="text-xs" style="color: var(--color-text-secondary)">保存后，调度器将在下一轮检查时读取新时刻（约一分钟）。</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <AppInput
          v-model="dailyReportTime"
          type="time"
          :input-attrs="{ 'aria-label': '日报生成时刻' }"
          :disabled="loadingTime || savingTime"
          @update:model-value="saveStatus = 'idle'"
        />
        <AppButton variant="secondary" size="sm" :loading="savingTime" :disabled="loadingTime || !dailyReportTime" @click="saveDailyReportTime">保存</AppButton>
        <span v-if="timeError && saveStatus === 'idle'" role="alert">{{ timeError }}</span>
        <AppSaveStatus :status="saveStatus" :error="timeError || undefined" @retry="saveDailyReportTime" />
      </div>
    </div>

    <div
      v-if="schedulerStatuses.some(job => job.name === 'board_upgrade_suggest')"
      class="rounded-xl p-4 space-y-3" style="border: 1px solid var(--color-border-subtle)"
    >
      <div class="flex items-center gap-3">
        <Icon icon="mdi:clock-edit-outline" width="20" style="color: var(--color-text-secondary)" />
        <h4 class="font-medium text-sm" style="color: var(--color-text-primary)">版块升级建议生成时刻</h4>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <AppInput v-model="boardTime" type="time" :disabled="scheduleTimeLoading" :input-attrs="{ 'aria-label': '版块升级建议生成时刻' }" />
        <AppButton
          variant="secondary" size="sm" :loading="scheduleTimeLoading" :disabled="!boardTime"
          @click="updateScheduleTime('board_upgrade_suggest', boardTime)"
        >保存</AppButton>
        <span role="status">{{ schedulerError || schedulerSuccess }}</span>
      </div>
    </div>
  </div>
</template>
