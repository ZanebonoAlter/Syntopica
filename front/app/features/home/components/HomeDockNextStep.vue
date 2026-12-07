<script setup lang="ts">
import AppButton from '~/components/ui/AppButton.vue'
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { NextStep } from '../composables/deriveHomeMap'

defineProps<{ step: NextStep; loading: boolean }>()
const emit = defineEmits<{ action: [step: NextStep] }>()
</script>

<template>
  <section class="dock-next" aria-label="下一步" :aria-busy="loading">
    <h2 class="dock-next-label">下一步</h2>
    <template v-if="loading">
      <p class="dock-note">正在读取态势</p>
      <AppSkeleton class="mt-2 h-4 w-24" aria-hidden="true" />
    </template>
    <template v-else>
      <p class="dock-reason">{{ step.reason }}</p>
      <AppButton class="dock-primary" data-home-dock-primary @click="emit('action', step)">
        {{ step.label }}
      </AppButton>
    </template>
  </section>
</template>
