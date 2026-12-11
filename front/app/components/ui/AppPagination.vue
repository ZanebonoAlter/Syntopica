<script setup lang="ts">
import { computed } from 'vue'
import AppButton from './AppButton.vue'

const props = withDefaults(defineProps<{
  page: number
  total: number
  perPage: number
  ariaLabel?: string
  dataTestid?: string
}>(), {
  ariaLabel: '分页',
})

const emit = defineEmits<{
  'update:page': [page: number]
  change: [page: number]
}>()

const pageCount = computed(() => Math.max(1, Math.ceil(Math.max(0, props.total) / Math.max(1, props.perPage))))
const currentPage = computed(() => Math.min(Math.max(1, Math.floor(props.page)), pageCount.value))

function goTo(page: number) {
  const next = Math.min(Math.max(1, page), pageCount.value)
  if (next === currentPage.value) return
  emit('update:page', next)
  emit('change', next)
}
</script>

<template>
  <nav
    class="app-pagination"
    :aria-label="ariaLabel"
    :data-testid="dataTestid"
  >
    <AppButton
      variant="secondary"
      size="sm"
      :disabled="currentPage <= 1"
      aria-label="上一页"
      data-testid="pagination-prev"
      @click="goTo(currentPage - 1)"
    >
      上一页
    </AppButton>
    <span class="app-pagination__info" aria-live="polite" data-testid="pagination-info">
      第 {{ currentPage }} / {{ pageCount }} 页 · 共 {{ total }} 条
    </span>
    <AppButton
      variant="secondary"
      size="sm"
      :disabled="currentPage >= pageCount"
      aria-label="下一页"
      data-testid="pagination-next"
      @click="goTo(currentPage + 1)"
    >
      下一页
    </AppButton>
  </nav>
</template>

<style scoped>
.app-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.app-pagination__info {
  min-width: 0;
}

@media (max-width: 767.98px) {
  .app-pagination {
    justify-content: space-between;
  }
}
</style>
