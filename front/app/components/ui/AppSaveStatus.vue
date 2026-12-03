<script setup lang="ts">
import { computed } from 'vue'
import AppButton from './AppButton.vue'

const props = defineProps<{
  status: 'idle' | 'saving' | 'saved' | 'error'
  error?: string
  dataTestid?: string
}>()

const emit = defineEmits<{
  retry: []
}>()

const message = computed(() => {
  switch (props.status) {
    case 'saving': return '保存中…'
    case 'saved': return '已保存'
    case 'error': return '保存失败'
    default: return ''
  }
})
</script>

<template>
  <div
    class="app-save-status"
    :class="`app-save-status--${status}`"
    :data-status="status"
    :data-testid="dataTestid"
    role="status"
    aria-live="polite"
  >
    <span v-if="message">{{ message }}</span>
    <template v-if="status === 'error'">
      <span aria-hidden="true"> · </span>
      <span v-if="error" class="app-save-status__error">{{ error }}</span>
      <AppButton
        variant="ghost"
        size="sm"
        aria-label="重试保存"
        data-testid="save-status-retry"
        @click="emit('retry')"
      >
        重试
      </AppButton>
    </template>
  </div>
</template>

<style scoped>
.app-save-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-height: 20px;
  color: var(--color-text-muted);
  font-size: 12px;
}

.app-save-status--saving {
  color: var(--color-info);
}

.app-save-status--saved {
  color: var(--color-success);
}

.app-save-status--error,
.app-save-status__error {
  color: var(--color-error);
}
</style>
