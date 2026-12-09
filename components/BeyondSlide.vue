<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import type { BeyondOption, BeyondSlideData } from "~/types/site"

const props = defineProps<{
  settings: Record<string, string>
  active: boolean
}>()

const { lang, t, ts } = useLang()

const root = ref<HTMLElement | null>(null)

const defaultBeyond = computed<BeyondSlideData>(() => ({
  title: t('beyondTitle'),
  tagline: t('beyondTagline'),
  paragraphs: [t('beyondP1'), t('beyondP2'), t('beyondP3')],
  prompt: t('beyondPrompt'),
  items: [
    { id: 'ideas', title: t('beyondIdeas'), icon: 'bulb', url: '' },
    { id: 'content', title: t('beyondContent'), icon: 'document', url: '' },
    { id: 'strategies', title: t('beyondStrategies'), icon: 'chart', url: '' },
    { id: 'proposals', title: t('beyondProposals'), icon: 'presentation', url: '' },
  ],
}))

const beyondData = computed<BeyondSlideData>(() => {
  const raw = ts(props.settings, 'beyond_slide')
  if (!raw) return defaultBeyond.value
  try {
    const parsed = JSON.parse(raw)
    const list = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.options) ? parsed.options : []
    if (parsed && list.length > 0) {
      return {
        title: parsed.title || defaultBeyond.value.title,
        tagline: parsed.tagline || defaultBeyond.value.tagline,
        paragraphs: Array.isArray(parsed.paragraphs) ? parsed.paragraphs : defaultBeyond.value.paragraphs,
        prompt: parsed.prompt || defaultBeyond.value.prompt,
        items: list,
      }
    }
    return defaultBeyond.value
  } catch {
    return defaultBeyond.value
  }
})

function fitNow() {
  nextTick(() => fitAll(root.value ?? document))
}

function isValidUrl(url: string | undefined): boolean {
  if (!url) return false
  const trimmed = url.trim()
  return trimmed !== "" && trimmed !== "#"
}

const BEYOND_LABEL_KEYS: Record<string, string> = {
  ideas: 'beyondIdeas',
  content: 'beyondContent',
  strategies: 'beyondStrategies',
  proposals: 'beyondProposals',
}

function optionLabel(item: BeyondOption): string {
  if (lang.value === 'ar' && item.id && BEYOND_LABEL_KEYS[item.id]) {
    return t(BEYOND_LABEL_KEYS[item.id]!)
  }
  return (item.title ?? item.label ?? '').trim()
}

watch(() => props.active, (active) => {
  if (active) fitNow()
})

onMounted(() => {
  fitNow()
  window.addEventListener("resize", fitNow)
  if (document.fonts?.ready) document.fonts.ready.then(fitNow)
})

onBeforeUnmount(() => {
  window.removeEventListener("resize", fitNow)
})
</script>

<template>
  <div ref="root" class="detail panel beyond-root">
    <div class="beyond-card fit" data-max="22" data-min="11">
      <div class="beyond-header">
        <h2>{{ beyondData.title }}</h2>
        <div class="beyond-tagline hl-ladder">{{ beyondData.tagline }}</div>
      </div>

      <div class="beyond-body">
        <p v-for="(paragraph, index) in beyondData.paragraphs" :key="index">
          {{ paragraph }}
        </p>
      </div>

      <div class="beyond-prompt hl-soft">
        {{ beyondData.prompt }}
      </div>

      <div class="beyond-grid" role="list">
        <component
          :is="isValidUrl(item.url) ? 'a' : 'span'"
          v-for="item in beyondData.items"
          :key="item.id"
          class="beyond-btn"
          :class="{ 'is-disabled': !isValidUrl(item.url) }"
          :href="isValidUrl(item.url) ? item.url : undefined"
          :target="isValidUrl(item.url) ? '_blank' : undefined"
          :rel="isValidUrl(item.url) ? 'noopener noreferrer' : undefined"
          role="listitem"
          :aria-disabled="isValidUrl(item.url) ? undefined : 'true'"
          :aria-label="optionLabel(item)"
        >
          <!-- Bulb icon -->
          <svg
            v-if="item.icon === 'bulb' || item.id === 'ideas'"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M9 18h6" />
            <path d="M10 22h4" />
            <path d="M12 2a7 7 0 0 0-7 7c0 3.03 1.7 5.67 4.17 6.72.63.27.83.74.83 1.28v1h4v-1c0-.54.2-1.01.83-1.28A7 7 0 0 0 19 9a7 7 0 0 0-7-7z" />
          </svg>

          <!-- Document icon -->
          <svg
            v-else-if="item.icon === 'document' || item.id === 'content'"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
            <polyline points="10 9 9 9 8 9" />
          </svg>

          <!-- Chart icon -->
          <svg
            v-else-if="item.icon === 'chart' || item.id === 'strategies'"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>

          <!-- Presentation icon -->
          <svg
            v-else
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>

          <span>{{ optionLabel(item) }}</span>
        </component>
      </div>
    </div>
  </div>
</template>
