<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'
import type { PipelineLine } from '../composables/useArticleProcessingStatus'

interface Props {
  /** 标题；失败态传「抓取失败/总结失败」并配 error tone，否则「处理详情」 */
  title?: string
  titleTone?: 'error' | 'neutral'
  lines: PipelineLine[]
  /** 失败错误文案（默认完整可见，超长滚动） */
  error?: string
  hint?: string
}

withDefaults(defineProps<Props>(), {
  title: '处理详情',
  titleTone: 'neutral',
  error: '',
  hint: '',
})

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div class="row-status-popover" role="dialog" aria-label="处理详情" @click.stop>
    <div class="rsp-title" :class="`rsp-title-${titleTone}`">
      <Icon :icon="titleTone === 'error' ? 'mdi:alert-circle' : 'mdi:information-slab-circle'" width="13" height="13" />
      <span>{{ title }}</span>
      <AppButton variant="ghost" size="sm" class="rsp-close" aria-label="关闭" @click="$emit('close')">
        <Icon icon="mdi:close" width="12" height="12" />
      </AppButton>
    </div>
    <div class="rsp-body">
      <div v-for="line in lines" :key="line.label" class="rsp-line">
        <span class="rsp-label">{{ line.label }}</span>
        <span class="rsp-value" :class="`rsp-value-${line.tone}`">{{ line.value }}</span>
      </div>
      <div v-if="error" class="rsp-error">{{ error }}</div>
    </div>
    <div v-if="hint" class="rsp-hint">{{ hint }}</div>
  </div>
</template>
