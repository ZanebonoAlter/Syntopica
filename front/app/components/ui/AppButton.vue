<script setup lang="ts">
interface Props {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  loading?: boolean
  type?: 'button' | 'submit' | 'reset'
}

withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  disabled: false,
  loading: false,
  type: 'button',
})
</script>

<template>
  <UButton
    :type="type"
    :variant="variant"
    :size="size"
    :disabled="disabled || loading"
    :loading="loading"
  >
    <template #leading>
      <span
        v-if="loading"
        class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
        aria-hidden="true"
      />
    </template>
    <template #default>
      <slot />
    </template>
  </UButton>
</template>
