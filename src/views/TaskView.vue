<script setup lang="ts">
/** @fileoverview Task list view, task actions, and file delete confirmation. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTaskStore } from '@/stores/task'
import { useTaskSelectionStore } from '@/stores/taskSelection'
import { usePreferenceStore } from '@/stores/preference'

import { useTaskActions } from '@/composables/useTaskActions'

import { useDialog } from 'naive-ui'
import { useAppMessage } from '@/composables/useAppMessage'
import TaskList from '@/components/task/TaskList.vue'
import TaskDetail from '@/components/task/TaskDetail.vue'
import TaskEmptyBrand from '@/components/task/TaskEmptyBrand.vue'

const props = withDefaults(defineProps<{ status?: string }>(), { status: 'all' })

const { t } = useI18n()
const taskStore = useTaskStore()
const preferenceStore = usePreferenceStore()
const showEmptyBrand = computed(() => preferenceStore.config.showLogoWhenEmpty && taskStore.isCurrentListEmpty)
const panelContentRef = ref<HTMLElement | null>(null)
const detailMounted = ref(taskStore.taskDetailVisible)
const detailReady = ref(taskStore.taskDetailVisible)
let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null

function clearScrollingState() {
  if (scrollIdleTimer !== null) {
    clearTimeout(scrollIdleTimer)
    scrollIdleTimer = null
  }
  panelContentRef.value?.classList.remove('is-scrolling')
}

function handlePanelScroll() {
  const el = panelContentRef.value
  if (!el) return
  if (scrollIdleTimer === null) {
    el.classList.add('is-scrolling')
  } else {
    clearTimeout(scrollIdleTimer)
  }
  scrollIdleTimer = setTimeout(() => {
    scrollIdleTimer = null
    el.classList.remove('is-scrolling')
  }, 120)
}

onBeforeUnmount(clearScrollingState)
const dialog = useDialog()
const message = useAppMessage()

const {
  handlePauseTask,
  handleResumeTask,
  handleRetryTask,
  handleRedownloadTask,
  handleFinishSharing,
  handleFinishMedia,
  handleDeleteTask,
  handleDeleteRecord,
  handleCopyLink,
  handleShowInfo,
  handleShowInFolder,
  handleOpenFile,
  handleSelectFiles,
} = useTaskActions({
  taskStore,
  preferenceConfig: () => preferenceStore.config,
  t,
  dialog,
  message,
  requestMagnetSelection: (gid) => useTaskSelectionStore().request({ kind: 'bt', gid }),
})

watch(
  () => taskStore.taskDetailVisible,
  async (visible) => {
    if (visible && !detailMounted.value) {
      detailMounted.value = true
      await nextTick()
      detailReady.value = true
      return
    }
    detailReady.value = visible
  },
)

watch(
  () => props.status,
  (status, previousStatus) => {
    if (previousStatus !== undefined && previousStatus !== status && panelContentRef.value) {
      panelContentRef.value.scrollTop = 0
    }
    void taskStore.changeCurrentList(status)
  },
  { immediate: true },
)
</script>

<template>
  <div class="task-view">
    <div class="panel-body">
      <TaskEmptyBrand :show="showEmptyBrand" />
      <div
        ref="panelContentRef"
        class="panel-content"
        @scroll.passive="handlePanelScroll"
        @pointermove.passive="clearScrollingState"
      >
        <TaskList
          @pause="handlePauseTask"
          @resume="handleResumeTask"
          @retry="handleRetryTask"
          @redownload="handleRedownloadTask"
          @finish-sharing="handleFinishSharing"
          @finish-media="handleFinishMedia"
          @delete="handleDeleteTask"
          @delete-record="handleDeleteRecord"
          @copy-link="handleCopyLink"
          @show-info="handleShowInfo"
          @folder="handleShowInFolder"
          @open-file="handleOpenFile"
          @select-files="handleSelectFiles"
        />
      </div>
    </div>
    <TaskDetail
      v-if="detailMounted"
      :show="detailReady && taskStore.taskDetailVisible"
      :task="taskStore.currentTaskItem"
      :files="taskStore.currentTaskFiles"
      @close="taskStore.hideTaskDetail()"
    />
  </div>
</template>

<style scoped>
.task-view {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.panel-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.panel-content {
  padding: 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
/* Suppress hover transitions on cards flying under a stationary cursor while scrolling,
   preventing per-frame Skia tile invalidations without blocking click targets. */
.panel-content.is-scrolling :deep(.task-item:hover .task-drag-rail),
.panel-content.is-scrolling :deep(.task-compact-item:hover .compact-drag-rail),
.panel-content.is-scrolling :deep(.task-drag-handle:hover) {
  opacity: 0.52;
  color: var(--m3-outline);
  border-right-color: color-mix(in srgb, var(--m3-outline-variant) 54%, transparent);
  background-color: color-mix(in srgb, var(--task-item-bg) 94%, var(--m3-on-surface) 6%);
  box-shadow: inset -1px 0 0 color-mix(in srgb, var(--m3-on-surface) 3%, transparent);
  transition: none;
}
.panel-content.is-scrolling :deep(.task-item-actions:hover) {
  border-color: var(--m3-surface-container-highest);
  background-color: var(--task-action-bg);
  transition: none;
}
.panel-content.is-scrolling :deep(.task-item-action:not(.task-item-action--emphasis):hover) {
  color: inherit;
  transition: none;
}
</style>
