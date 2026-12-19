<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAIAdminApi } from '~/api'
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { EmbeddingDimensionInfo } from '~/types/ai'

const result = ref<EmbeddingDimensionInfo | 'loading' | 'error'>('loading')

async function loadDimension() {
  result.value = 'loading'
  try {
    const response = await useAIAdminApi().getEmbeddingDimension()
    result.value = response.success && response.data ? response.data : 'error'
  } catch {
    result.value = 'error'
  }
}

onMounted(loadDimension)
</script>

<template>
  <section aria-label="当前向量维度">
    <h3 class="mb-2 text-sm font-medium">当前向量维度</h3>
    <div aria-live="polite" class="flex min-h-8 flex-wrap items-center gap-2 text-sm text-[var(--color-text-secondary)]">
      <template v-if="result === 'loading'">
        <AppSkeleton variant="rect" :width="72" :height="28" label="正在读取向量维度" />
        正在读取当前向量维度…
      </template>
      <template v-else-if="result === 'error'">
        <span class="text-[var(--color-error)]">当前向量维度暂不可用</span>
        <AppButton variant="secondary" size="sm" @click="loadDimension">重试</AppButton>
      </template>
      <span v-else-if="result.empty">尚未产生向量</span>
      <template v-else>
        <strong class="text-2xl tabular-nums text-[var(--color-text-primary)]">{{ result.dimension }}</strong> 维
        <span class="[overflow-wrap:anywhere]">来源模型：{{ result.model }}</span>
        <span>存量：{{ result.rows.toLocaleString('zh-CN') }} 行</span>
      </template>
    </div>
    <p class="mt-1 text-xs text-[var(--color-text-secondary)]">维度由向量模型的实际输出决定，此处只读，不可配置。</p>
  </section>
</template>
