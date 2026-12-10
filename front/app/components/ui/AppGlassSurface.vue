<script setup lang="ts">
withDefaults(defineProps<{ as?: string }>(), {
  as: 'div',
})
</script>

<template>
  <component :is="as" class="app-glass-surface">
    <slot />
  </component>
</template>

<style scoped>
:where(.app-glass-surface) {
  position: relative;
}

.app-glass-surface {
  --glass-surface-radius: 16px;

  background-color: var(--glass-bg);
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  border: 1px solid var(--glass-edge);
  border-radius: var(--glass-surface-radius);
  box-shadow: var(--glass-shadow);
  opacity: 1;
  transform: var(--glass-position, none);
  transition: box-shadow var(--duration-fast) var(--ease-standard);
}

.app-glass-surface:not(.home-queue-glass) {
  animation: glass-panel-in var(--duration-base) var(--ease-spring) backwards;
}

.app-glass-surface::before {
  content: '';
  pointer-events: none;
  position: absolute;
  inset: 0;
  border: 1px solid var(--glass-highlight);
  border-radius: calc(var(--glass-surface-radius) - 1px);
  opacity: 0.72;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

@media (hover: hover) {
  .app-glass-surface:hover { box-shadow: var(--shadow-strong); }
  .app-glass-surface:hover::before { opacity: 1; }
}

@supports not (backdrop-filter: blur(1px)) {
  .app-glass-surface {
    background-color: var(--glass-card);
    backdrop-filter: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .app-glass-surface {
    background-color: var(--glass-card);
    backdrop-filter: none;
  }
}
@keyframes glass-panel-in {
  from { opacity: 0; transform: var(--glass-position, translateY(0)) translateY(6px); }
}

.app-glass-surface.home-station-leave-active {
  animation: glass-panel-out var(--duration-base) var(--ease-standard) both;
}

@keyframes glass-panel-out {
  to { opacity: 0; transform: var(--glass-position, translateY(0)) translateY(6px); }
}

@media (prefers-reduced-motion: reduce) {
  .app-glass-surface:not(.home-queue-glass) { animation: none; }
  .app-glass-surface, .app-glass-surface::before { transition: none; }
}
</style>

<style>
[data-slot='content']:has(> :is(.home-glass-tooltip, .board-card)) {
  opacity: 1;
  transform: none;
  animation: home-tooltip-in var(--duration-base) var(--ease-spring) backwards;
}
[data-slot='content'][data-state='closed']:has(> :is(.home-glass-tooltip, .board-card)) {
  animation: home-tooltip-out var(--duration-base) var(--ease-standard) both;
}
@keyframes home-tooltip-in {
  from { opacity: 0; transform: translateY(6px); }
}
@keyframes home-tooltip-out {
  to { opacity: 0; transform: translateY(6px); }
}

.glass-state-stack { position: relative; }
.glass-state-enter-active,
.glass-state-leave-active {
  transition: opacity calc(var(--duration-slow) / 2) var(--ease-standard);
}
.glass-state-leave-active {
  position: absolute !important;
  inset: 0 0 auto;
  interactivity: inert;
  pointer-events: none;
}
.glass-state-enter-from, .glass-state-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  [data-slot='content']:has(> :is(.home-glass-tooltip, .board-card)),
  [data-slot='content'][data-state='closed']:has(> :is(.home-glass-tooltip, .board-card)) { animation: none; }
  .glass-state-enter-active, .glass-state-leave-active { transition: none; }
  .glass-state-leave-active { visibility: hidden; }
  .glass-state-enter-from { opacity: 1; }
}
</style>
