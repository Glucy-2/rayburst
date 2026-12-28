<script setup lang="ts">
/** Route-backed preference tabs retain the shared unsaved-change guard. */
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { NTabs, NTab } from 'naive-ui'
import { preferenceDestinations } from '@/components/layout/navigation'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const selectedTab = computed(() => String(route.name ?? 'preference-general'))
function navigate(name: string) {
  void router.push({ name })
}

let preloadTimer: ReturnType<typeof setTimeout> | null = null
onMounted(() => {
  // Pre-warm lazy preference tab chunks after the entrance transition settles.
  preloadTimer = setTimeout(() => {
    preloadTimer = null
    void Promise.allSettled([
      import('@/components/preference/General.vue'),
      import('@/components/preference/Downloads.vue'),
      import('@/components/preference/BitTorrent.vue'),
      import('@/components/preference/Ed2k.vue'),
      import('@/components/preference/Network.vue'),
      import('@/components/preference/Advanced.vue'),
    ])
  }, 240)
})
onBeforeUnmount(() => {
  if (preloadTimer !== null) {
    clearTimeout(preloadTimer)
    preloadTimer = null
  }
})
</script>

<template>
  <div class="preference-view">
    <NTabs class="preference-tabs" :value="selectedTab" type="line" @update:value="navigate">
      <NTab v-for="key in preferenceDestinations" :key="key" :name="'preference-' + key">
        {{ t('preferences.' + key) }}
      </NTab>
    </NTabs>
    <div class="panel-body">
      <router-view v-slot="{ Component, route: innerRoute }">
        <Transition name="fade" mode="out-in">
          <KeepAlive>
            <component :is="Component" :key="innerRoute.path" />
          </KeepAlive>
        </Transition>
      </router-view>
    </div>
  </div>
</template>

<style scoped>
.preference-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.preference-tabs {
  padding: 8px var(--content-gutter) 0;
  flex-shrink: 0;
}
.panel-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
