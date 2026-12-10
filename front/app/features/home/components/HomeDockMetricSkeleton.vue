<script setup lang="ts">
import AppSkeleton from '~/components/ui/AppSkeleton.vue'
import type { HomeStageId } from '../composables/deriveHomeMap'

const props = defineProps<{ stage: HomeStageId }>()
const stages = { 1: 'articles', 2: 'tagging', 3: 'boards', 4: 'report' } as const
const sourceTiles = Array.from({ length: 14 }, (_, index) => index)
const rankRows = Array.from({ length: 5 }, (_, index) => index)
</script>

<template>
  <div :data-testid="`dock-skeleton-${stages[props.stage]}`" aria-hidden="true">
    <div v-if="stage === 1" class="source-placeholder">
      <div class="source-placeholder__grid">
        <AppSkeleton v-for="tile in sourceTiles" :key="tile" variant="rect" :width="32" :height="32" class="source-placeholder__tile" />
      </div>
      <AppSkeleton variant="rect" width="100%" :height="32" class="source-placeholder__pending" />
    </div>

    <div v-else-if="stage === 2" class="engine-placeholder">
      <div v-for="engine in 2" :key="engine" class="engine-shell">
        <div class="engine-shell__head">
          <AppSkeleton variant="circle" :width="40" :height="40" />
          <div class="engine-shell__identity">
            <AppSkeleton variant="rect" width="70%" :height="14" />
            <AppSkeleton variant="rect" width="90%" :height="10" />
          </div>
        </div>
        <div class="engine-shell__counts">
          <AppSkeleton variant="rect" width="42%" :height="12" />
          <AppSkeleton variant="rect" width="30%" :height="12" />
        </div>
        <AppSkeleton variant="rect" width="100%" :height="24" class="engine-shell__line" />
        <AppSkeleton variant="rect" width="100%" :height="3" />
      </div>
    </div>

    <div v-else-if="stage === 3" class="board-placeholder">
      <div v-for="row in rankRows" :key="row" class="board-placeholder__row">
        <AppSkeleton variant="rect" width="104" :height="12" />
        <AppSkeleton variant="rect" width="100%" :height="6" />
        <AppSkeleton variant="rect" :width="28" :height="12" />
      </div>
    </div>

    <div v-else class="track-placeholder">
      <div class="track-placeholder__route">
        <AppSkeleton variant="rect" width="100%" :height="2" />
        <AppSkeleton v-for="node in 2" :key="node" variant="circle" :width="10" :height="10" class="track-placeholder__node" />
        <AppSkeleton variant="rect" :width="32" :height="24" class="track-placeholder__letter" />
      </div>
      <AppSkeleton variant="rect" :width="36" :height="36" class="track-placeholder__mailbox" />
      <div class="track-placeholder__facts">
        <AppSkeleton variant="rect" width="55%" :height="12" />
        <AppSkeleton variant="rect" width="96" :height="18" />
        <AppSkeleton variant="rect" width="72" :height="12" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.source-placeholder,
.engine-placeholder,
.board-placeholder,
.track-placeholder { height: var(--dock-visual-height, 128px); min-width: 0; }

.source-placeholder:deep(.app-skeleton__line),
.engine-placeholder:deep(.app-skeleton__line),
.board-placeholder:deep(.app-skeleton__line),
.track-placeholder:deep(.app-skeleton__line) { background: var(--color-panel-skeleton); }

.source-placeholder { display: flex; flex-direction: column; gap: 4px; }
.source-placeholder__grid { display: grid; grid-template-columns: repeat(auto-fill, 32px); grid-template-rows: repeat(2, 32px); gap: 6px; }
.source-placeholder__tile { border-radius: 8px; }
.source-placeholder__pending { border-radius: 8px; }

.engine-placeholder { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.engine-shell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 16px;
  border-radius: 12px;
  background: var(--glass-card);
  box-shadow: var(--shadow-subtle);
}
.engine-shell__head { display: flex; align-items: center; gap: 8px; height: 40px; }
.engine-shell__identity { display: flex; flex: 1; flex-direction: column; gap: 3px; min-width: 0; }
.engine-shell__counts { display: flex; justify-content: space-between; height: 18px; }
.engine-shell__line { border-radius: 999px; }

.board-placeholder { display: flex; flex-direction: column; justify-content: space-between; }
.board-placeholder__row { display: grid; grid-template-columns: 104px minmax(0, 1fr) 28px; align-items: center; gap: 8px; height: 20px; }
.board-placeholder__row :deep(.app-skeleton__line) { border-radius: 999px; }

.track-placeholder { position: relative; }
.track-placeholder__route { position: absolute; top: 44px; right: 56px; left: 8%; display: flex; align-items: center; justify-content: space-between; }
.track-placeholder__node { border-radius: 50%; }
.track-placeholder__letter { border-radius: 5px; }
.track-placeholder__mailbox { position: absolute; top: 0; right: 0; }
.track-placeholder__facts { position: absolute; right: 0; bottom: 0; left: 10px; display: grid; grid-template-columns: 1fr auto; gap: 6px; }
.track-placeholder__facts :last-child { grid-column: 2; }
</style>
