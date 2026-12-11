<script setup lang="ts">
import { Icon } from "@iconify/vue"
import type { Category } from '~/types'

const props = defineProps<{
  category: Category
}>()

const emit = defineEmits<{
  close: []
  updated: []
}>()

const apiStore = useApiStore()

const name = ref(props.category.name)
const icon = ref(props.category.icon)
const color = ref(props.category.color)
const description = ref(props.category.description)
const loading = ref(false)
const error = ref<string | null>(null)

const colorOptions = [
  '#3b6b87', // ink blue
  '#c12f2f', // print red
  '#2d8a7a', // teal
  '#d4883c', // amber
  '#4a5d8a', // indigo
  '#3d7a4a', // forest
  '#5a5a5a', // charcoal
]

const iconOptions = [
  'mdi:folder',
  'mdi:code-tags',
  'mdi:newspaper',
  'mdi:palette',
  'mdi:post',
  'mdi:brain',
  'mdi:cube-outline',
  'mdi:rocket',
  'mdi:book',
  'mdi:school',
]

async function handleSubmit() {
  if (!name.value) return

  loading.value = true
  error.value = null

  const response = await apiStore.updateCategory(props.category.id, {
    name: name.value,
    icon: icon.value,
    color: color.value,
    description: description.value,
  })

  loading.value = false

  if (response.success) {
    emit('updated')
    emit('close')
  } else {
    error.value = response.error || 'Failed to update category'
  }
}
</script>

<template>
  <AppDialog :model-value="true" size="md" @update:model-value="emit('close')" title="编辑分类">
    <div class="space-y-5">
      <!-- Name -->
      <div class="space-y-2">
        <label class="flex items-center gap-2 text-sm font-semibold text-gray-700">
          <Icon icon="mdi:label" width="16" height="16" class="text-[var(--color-text-secondary)]" />
          分类名称
          <span class="text-red-500">*</span>
        </label>
        <AppInput v-model="name" type="text" placeholder="例如：技术博客" />
      </div>

      <!-- Icon & Color in Grid -->
      <div class="grid grid-cols-2 gap-5">
        <!-- Icon -->
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <Icon icon="mdi:emoticon-happy" width="16" height="16" class="text-[var(--color-text-secondary)]" />
            图标
          </label>
          <div class="grid grid-cols-5 gap-2">
            <AppButton
              v-for="iconOption in iconOptions"
              :key="iconOption"
              class="p-2.5 rounded-xl border-2 transition hover:shadow-md"
              :class="icon === iconOption ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-hover)] shadow-md scale-105' : 'border-gray-200 hover:border-[var(--color-border-medium)] hover:bg-[var(--color-bg-hover)]/50'"
              variant="ghost"
              size="sm"
              :aria-label="`选择图标 ${iconOption}`"
              :aria-pressed="icon === iconOption"
              @click="icon = iconOption"
            >
              <Icon :icon="iconOption" width="20" height="20" :class="icon === iconOption ? 'text-[var(--color-text-secondary)]' : 'text-gray-600'" />
            </AppButton>
          </div>
          <!-- Preview -->
          <div class="flex items-center gap-2 px-3 py-2.5 bg-white/60 rounded-xl border border-gray-200/60">
            <div class="w-9 h-9 rounded-xl flex items-center justify-center shadow-sm" :style="{ backgroundColor: color }">
              <Icon :icon="icon" width="20" height="20" class="text-white" />
            </div>
            <span class="text-sm text-gray-600 font-medium">预览</span>
          </div>
        </div>

        <!-- Color -->
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <Icon icon="mdi:palette" width="16" height="16" class="text-[var(--color-text-secondary)]" />
            颜色
          </label>
          <div class="grid grid-cols-4 gap-2.5">
            <AppButton
              v-for="colorOption in colorOptions"
              :key="colorOption"
              class="aspect-square rounded-xl border-2 transition hover:scale-110 hover:shadow-lg active:scale-100"
              :class="color === colorOption ? 'border-gray-700 scale-110 shadow-lg ring-4 ring-primary-100' : 'border-transparent hover:border-gray-300'"
              variant="ghost"
              size="sm"
              :aria-label="`选择颜色 ${colorOption}`"
              :aria-pressed="color === colorOption"
              :style="{ backgroundColor: colorOption }"
              @click="color = colorOption"
            >
              <Icon
                v-if="color === colorOption"
                icon="mdi:check"
                width="16"
                height="16"
                class="text-white drop-shadow-md"
              />
            </AppButton>
          </div>
        </div>
      </div>

      <!-- Description -->
      <div class="space-y-2">
        <label class="flex items-center gap-2 text-sm font-semibold text-gray-700">
          <Icon icon="mdi:text-box" width="16" height="16" class="text-[var(--color-text-secondary)]" />
          描述
          <span class="text-xs font-normal text-gray-400">(可选)</span>
        </label>
        <textarea
          v-model="description"
          placeholder="添加分类描述..."
          class="input w-full resize-none"
          rows="3"
        />
      </div>

      <!-- Error -->
      <Transition
        enter-active-class="transition ease-out duration-(--duration-base)"
        enter-from-class="opacity-0 translate-y-1"
        enter-to-class="opacity-100 translate-y-0"
        leave-active-class="transition ease-in duration-(--duration-fast)"
        leave-from-class="opacity-100 translate-y-0"
        leave-to-class="opacity-0 translate-y-1"
      >
        <div
          v-if="error"
          class="flex items-start gap-3 p-4 bg-red-50/80 backdrop-blur-sm border-2 border-red-200 rounded-lg"
        >
          <Icon icon="mdi:alert-circle" width="20" height="20" class="text-red-500 shrink-0 mt-0.5" />
          <p class="text-sm font-medium text-red-700">{{ error }}</p>
        </div>
      </Transition>
    </div>

    <template #footer>
      <AppButton variant="secondary" @click="emit('close')">
        取消
      </AppButton>
      <AppButton
        variant="primary"
        :disabled="!name || loading"
        @click="handleSubmit"
      >
        <Icon
          :icon="loading ? 'mdi:loading' : 'mdi:check'"
          :class="{ 'animate-spin': loading }"
          width="18"
          height="18"
        />
        {{ loading ? '保存中...' : '保存更改' }}
      </AppButton>
    </template>
  </AppDialog>
</template>
