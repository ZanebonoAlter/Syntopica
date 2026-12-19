<script setup lang="ts">
import { Icon } from '@iconify/vue'
import AppButton from '~/components/ui/AppButton.vue'

const props = defineProps<{
  count: number
  regenerating: boolean
  blockedReason: string | null
}>()

const emit = defineEmits<{
  regenerate: []
}>()
</script>

<template>
  <div
    v-if="props.count > 0"
    class="dun-notice"
    role="status"
    data-testid="unmatched-notice"
  >
    <Icon icon="mdi:alert-circle-outline" class="dun-notice__icon" aria-hidden="true" />
    <p class="dun-notice__text">
      {{ props.count }} 个分区未能归入话题泳道（生成时向量服务不可用），暂时不能标记关键事件。重新生成后会重新归属。
    </p>
    <AppButton
      variant="secondary"
      size="sm"
      class="dun-notice__action"
      data-testid="unmatched-regenerate"
      :loading="props.regenerating"
      :disabled="props.regenerating || !!props.blockedReason"
      :title="props.blockedReason || '整份覆盖这一天（窗口内）'"
      @click="emit('regenerate')"
    >
      重新生成这天
    </AppButton>
  </div>
</template>

<style scoped>
.dun-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem 0.75rem;
  padding: 0.65rem 0.85rem;
  border-left: 2px solid var(--color-warning);
  background: var(--color-warning-subtle);
  color: var(--color-warning-text);
  font-size: 0.8rem;
  line-height: 1.5;
}

.dun-notice__icon {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
}

.dun-notice__text {
  flex: 1 1 16rem;
  min-width: 0;
  margin: 0;
}

.dun-notice__action {
  flex: 0 0 auto;
  margin-left: auto;
}

@media (max-width: 720px) {
  .dun-notice__action {
    margin-left: 0;
  }
}
</style>
