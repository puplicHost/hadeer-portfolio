<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Brand, Chapter } from '~/types/site'

const props = withDefaults(
  defineProps<{
    chapter: Chapter
    settings: Record<string, string>
    active: boolean
    brands?: Brand[]
  }>(),
  {
    brands: () => [],
  },
)

const { dir, t, tr, ts } = useLang()

const root = ref<HTMLElement | null>(null)
type TabKey = 'story' | 'skills' | 'next' | 'work'
const tab = ref<TabKey>('story')
const isMobile = ref(false)
let media: MediaQueryList | null = null

const skillsTitle = computed(
  () => ts(props.settings, `skills_title_${props.chapter.slug}`) || t('skillsDefaultTitle'),
)

const hasStory = computed(() => Boolean(tr(props.chapter, 'story_html').trim()))
const hasSkills = computed(() => Boolean(props.chapter.skills && props.chapter.skills.length > 0))
const hasNext = computed(() => Boolean(tr(props.chapter, 'next_html').trim()))
const hasWork = computed(() => Boolean(props.chapter.projects && props.chapter.projects.length > 0))

const availableTabs = computed<TabKey[]>(() => {
  if (isMobile.value) {
    const list: TabKey[] = []
    if (hasWork.value) list.push('work')
    if (hasStory.value) list.push('story')
    if (hasSkills.value) list.push('skills')
    if (hasNext.value) list.push('next')
    return list
  } else {
    const list: TabKey[] = []
    if (hasStory.value) list.push('story')
    if (hasSkills.value) list.push('skills')
    if (hasNext.value) list.push('next')
    return list
  }
})

const tabLabels = computed<Record<TabKey, string>>(() => ({
  story: ts(props.settings, 'tab_story') || t('tabStory'),
  skills: ts(props.settings, 'tab_skills') || t('tabSkills'),
  next: ts(props.settings, 'tab_next') || t('tabNext'),
  work: ts(props.settings, 'tab_work') || t('tabWork'),
}))

function syncMobile(event?: MediaQueryListEvent) {
  isMobile.value = event ? event.matches : (media?.matches ?? false)
  if (isMobile.value) {
    if (hasWork.value) {
      tab.value = 'work'
    } else if (!availableTabs.value.includes(tab.value)) {
      tab.value = availableTabs.value[0] || 'story'
    }
  } else {
    if (tab.value === 'work' || !availableTabs.value.includes(tab.value)) {
      tab.value = availableTabs.value[0] || 'story'
    }
  }
  nextTick(() => fitAll(root.value ?? document))
}

function fitNow() {
  nextTick(() => fitAll(root.value ?? document))
}

function selectTab(next: TabKey) {
  tab.value = next
  fitNow()
}

function onTabKeydown(event: KeyboardEvent) {
  const tabs = availableTabs.value
  const currentIndex = tabs.indexOf(tab.value)
  if (currentIndex === -1) return

  let nextIndex = -1
  // RTL: Left Arrow moves forward; LTR: Right Arrow moves forward.
  const forwardKey = dir.value === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
  const backwardKey = dir.value === 'rtl' ? 'ArrowRight' : 'ArrowLeft'
  if (event.key === forwardKey) {
    nextIndex = (currentIndex + 1) % tabs.length
  } else if (event.key === backwardKey) {
    nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = tabs.length - 1
  }

  if (nextIndex !== -1) {
    event.preventDefault()
    const targetTab = tabs[nextIndex]!
    selectTab(targetTab)
    nextTick(() => {
      const btn = root.value?.querySelector<HTMLButtonElement>(`#tab-${props.chapter.slug}-${targetTab}`)
      btn?.focus()
    })
  }
}

watch(
  availableTabs,
  (tabs) => {
    if (!tabs.includes(tab.value)) {
      tab.value = tabs[0] || 'story'
    }
  },
  { immediate: true },
)

watch(
  () => props.active,
  (active) => {
    if (active) fitNow()
  },
)

watch(tab, fitNow)

onMounted(() => {
  media = window.matchMedia('(max-width: 900px)')
  syncMobile()
  media.addEventListener('change', syncMobile)
  window.addEventListener('resize', fitNow)
  if (document.fonts?.ready) document.fonts.ready.then(fitNow)
})

onBeforeUnmount(() => {
  media?.removeEventListener('change', syncMobile)
  window.removeEventListener('resize', fitNow)
})
</script>

<template>
  <div
    ref="root"
    class="detail"
    :class="[`detail-${props.chapter.kind}`, { reverse: props.chapter.position % 2 === 0 }]"
  >
    <div class="detail-text panel">
      <BrandStrip :brands="props.brands"
              :hide-brands="true" />
      <div class="detail-header">
        <div class="detail-num">{{ String(props.chapter.position).padStart(2, '0') }}</div>
        <div>
          <span v-if="tr(props.chapter, 'badge_text').trim()" class="detail-meta">{{ tr(props.chapter, 'badge_text') }}</span>
          <h2 class="detail-title">{{ tr(props.chapter, 'title') }}</h2>
        </div>
      </div>

      <!-- Render tabs row only if > 1 tab exists -->
      <div
        v-if="availableTabs.length > 1"
        class="tabs"
        role="tablist"
        :aria-label="t('sectionsAria', { title: tr(props.chapter, 'title') })"
        @keydown="onTabKeydown"
      >
        <template v-for="(t, idx) in availableTabs" :key="t">
          <button
            :id="`tab-${props.chapter.slug}-${t}`"
            role="tab"
            :aria-selected="tab === t"
            :tabindex="tab === t ? 0 : -1"
            :aria-controls="`panel-${props.chapter.slug}-${t}`"
            class="tab"
            :class="[{ on: tab === t }, `tab-${t}`]"
            @click="selectTab(t)"
          >
            {{ tabLabels[t] }}
          </button>

          <span v-if="idx < availableTabs.length - 1" class="tab-arrow" aria-hidden="true">
            <svg viewBox="0 0 46 22" fill="none">
              <path d="M 40 17 Q 24 2 8 13" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
              <path d="M 16 8 L 8 13 L 15 19" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
        </template>
      </div>

      <div class="panes">
        <!-- Story Panel -->
        <div
          v-if="hasStory"
          :id="`panel-${props.chapter.slug}-story`"
          role="tabpanel"
          tabindex="0"
          :aria-labelledby="`tab-${props.chapter.slug}-story`"
          class="pane fit"
          :class="{ on: tab === 'story' || availableTabs.length <= 1 }"
          data-max="23"
          data-min="12"
          v-html="tr(props.chapter, 'story_html')"
        />

        <!-- Skills Panel -->
        <div
          v-if="hasSkills"
          :id="`panel-${props.chapter.slug}-skills`"
          role="tabpanel"
          tabindex="0"
          :aria-labelledby="`tab-${props.chapter.slug}-skills`"
          class="pane fit"
          :class="{ on: tab === 'skills' }"
          data-max="19"
          data-min="12"
        >
          <SkillList :skills="props.chapter.skills" :title="skillsTitle" />
        </div>

        <!-- Next Step Panel -->
        <div
          v-if="hasNext"
          :id="`panel-${props.chapter.slug}-next`"
          role="tabpanel"
          tabindex="0"
          :aria-labelledby="`tab-${props.chapter.slug}-next`"
          class="pane fit"
          :class="{ on: tab === 'next' }"
          data-max="23"
          data-min="12"
          v-html="tr(props.chapter, 'next_html')"
        />

        <!-- Mobile Work Panel -->
        <div
          v-if="isMobile && hasWork"
          :id="`panel-${props.chapter.slug}-work`"
          role="tabpanel"
          tabindex="0"
          :aria-labelledby="`tab-${props.chapter.slug}-work`"
          class="pane pane-work"
          :class="{ on: tab === 'work' }"
        >
          <div class="detail-visual">
            <Showcase
              :projects="props.chapter.projects"
              :settings="props.settings"
              :active="props.active && tab === 'work'"
              :wide="props.chapter.slug === 'social'"
              :brands="props.brands"
              :hide-brands="true"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Desktop Visual Showcase -->
    <div v-if="!isMobile && hasWork" class="detail-visual">
      <Showcase
        :projects="props.chapter.projects"
        :settings="props.settings"
        :active="props.active"
        :wide="props.chapter.slug === 'social'"
        :brands="props.brands"
              :hide-brands="true"
      />
    </div>
  </div>
</template>
