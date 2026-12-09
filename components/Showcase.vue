<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Brand, Project } from '~/types/site'

const props = withDefaults(
  defineProps<{
    projects: Project[]
    settings: Record<string, string>
    active: boolean
    wide?: boolean
    brands?: Brand[]
    hideBrands?: boolean
  }>(),
  {
    brands: () => [],
    wide: false,
    hideBrands: false,
  },
)

const { lang, t, tr, ts } = useLang()

const idx = ref(0)
const selectedBrandId = ref<string | null>(null)
const reduceMotion = ref(false)
const client = useSupabaseClient()
let timer: ReturnType<typeof setInterval> | null = null

const pad2 = (n: number) => String(n).padStart(2, '0')

interface BrandItem {
  id: string
  name: string
  logo_path?: string
}

function brandName(brand: { name: string; name_en?: string | null }): string {
  return lang.value === 'en' && brand.name_en?.trim() ? brand.name_en : brand.name
}

function groupName(project: Project): string {
  return (lang.value === 'en' && project.brand_group_en?.trim() ? project.brand_group_en : project.brand_group) ?? ''
}

const chapterBrands = computed<BrandItem[]>(() => {
  const result: BrandItem[] = []
  const seen = new Set<string>()

  // 1. Check props.brands matched against projects
  if (props.brands && props.brands.length > 0) {
    for (const b of props.brands) {
      const matches = props.projects.some(
        (p) =>
          p.brand_id === b.id ||
          p.brand?.id === b.id ||
          (groupName(p) && groupName(p).split('|')[0]?.trim() === brandName(b)),
      )
      if (matches && !seen.has(b.id)) {
        seen.add(b.id)
        result.push({ id: b.id, name: brandName(b), logo_path: b.logo_path })
      }
    }
  }

  // 2. Fallback: check project.brand_id or project.brand_group
  for (const p of props.projects) {
    if (p.brand_id && !seen.has(p.brand_id)) {
      seen.add(p.brand_id)
      result.push({
        id: p.brand_id,
        name: p.brand ? brandName(p.brand) : tr(p, 'title'),
        logo_path: p.brand?.logo_path,
      })
    } else if (!p.brand_id && groupName(p)) {
      const name = groupName(p).split('|')[0]?.trim() || groupName(p)
      if (name && !seen.has(name)) {
        seen.add(name)
        result.push({ id: name, name })
      }
    }
  }

  return result
})

const filteredProjects = computed(() => {
  if (!selectedBrandId.value) return props.projects
  return props.projects.filter((p) => {
    if (p.brand_id === selectedBrandId.value) return true
    if (p.brand?.id === selectedBrandId.value) return true
    if (p.brand && brandName(p.brand) === selectedBrandId.value) return true
    if (groupName(p) && groupName(p).split('|')[0]?.trim() === selectedBrandId.value) return true
    return false
  })
})

function brandLogoUrl(path?: string) {
  if (!path) return ''
  if (/^https?:\/\//i.test(path)) return path
  return client.storage.from('project-images').getPublicUrl(path).data.publicUrl
}

function coverUrl(project: Project) {
  if (!project.cover_image_path) return ''
  if (/^https?:\/\//i.test(project.cover_image_path)) return project.cover_image_path
  return client.storage.from('project-images').getPublicUrl(project.cover_image_path).data.publicUrl
}

function selectBrand(brandId: string | null) {
  selectedBrandId.value = brandId
  idx.value = 0
}

function go(index: number) {
  const total = filteredProjects.value.length
  if (!total) return
  idx.value = ((index % total) + total) % total
}

function move(direction: number) {
  go(idx.value + direction)
}

function startTimer() {
  stopTimer()
  if (reduceMotion.value) return
  timer = setInterval(() => {
    if (!props.active) return
    go(idx.value + 1)
  }, 5500)
}

function stopTimer() {
  if (timer) clearInterval(timer)
  timer = null
}

watch(
  () => filteredProjects.value.length,
  (total) => {
    if (idx.value >= total) idx.value = 0
  },
)

watch(lang, () => selectBrand(null))

onMounted(() => {
  reduceMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  startTimer()
})

onBeforeUnmount(stopTimer)
</script>

<template>
  <!-- Circular Brand Logo Strip -->
  <div
    v-if="!props.hideBrands && chapterBrands.length > 1"
    class="brand-logo-strip"
    role="toolbar"
    :aria-label="ts(props.settings, 'brand_section_label') || t('brandSection')"
  >
    <!-- Clear filter (All) -->
    <button
      class="brand-logo-btn brand-all-btn"
      :class="{ on: selectedBrandId === null }"
      :aria-pressed="selectedBrandId === null"
      type="button"
      @click="selectBrand(null)"
    >
      {{ t('showcaseAll') }}
    </button>

    <!-- Brand circular buttons -->
    <button
      v-for="brand in chapterBrands"
      :key="brand.id"
      class="brand-logo-btn"
      :class="{ on: selectedBrandId === brand.id }"
      :aria-pressed="selectedBrandId === brand.id"
      :aria-label="brand.name"
      type="button"
      @click="selectBrand(brand.id)"
    >
      <img
        v-if="brand.logo_path && brandLogoUrl(brand.logo_path)"
        :src="brandLogoUrl(brand.logo_path)"
        :alt="brand.name"
        class="brand-logo-img"
        loading="lazy"
      />
      <span v-else class="brand-logo-text">{{ brand.name }}</span>
    </button>
  </div>

  <div class="showcase" :style="props.wide ? { aspectRatio: '16 / 9' } : undefined">
    <div class="showcase-viewport">
      <div
        class="showcase-track"
        :style="{ transform: `translateX(${(lang === 'en' ? -idx : idx) * 100}%)` }"
      >
        <div v-for="(project, i) in filteredProjects" :key="project.id" class="work-card">
          <img
            v-if="coverUrl(project)"
            class="work-cover-top"
            :src="coverUrl(project)"
            :alt="tr(project, 'title')"
            loading="lazy"
          />
          <div class="marker">{{ tr(project, 'marker') }}</div>
          <div class="work-num">{{ pad2(i + 1) }}</div>
          <div>
            <div class="work-title">{{ tr(project, 'title') }}</div>
            <div class="work-domain">{{ tr(project, 'subtitle') }}</div>
            <p v-if="tr(project, 'result_text')" class="work-result">{{ tr(project, 'result_text') }}</p>
            <a
              v-if="project.url && project.url.trim()"
              class="work-link"
              :href="project.url"
              target="_blank"
              rel="noopener"
            >
              {{ tr(project, 'cta_label') || t('workCta') }}
              <svg class="flip-rtl" width="14" height="10" viewBox="0 0 14 10" fill="none">
                <path
                  d="M 1 5 L 13 5 M 13 5 L 9 1 M 13 5 L 9 9"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </div>

    <!-- Arrows only if > 1 project -->
    <template v-if="filteredProjects.length > 1">
      <button
        class="showcase-arrow sa-prev"
        :aria-label="ts(props.settings, 'showcase_prev_label') || t('showcasePrev')"
        type="button"
        @click="move(1)"
      >
        <svg class="flip-rtl" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M 6 3 L 11 8 L 6 13" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button
        class="showcase-arrow sa-next"
        :aria-label="ts(props.settings, 'showcase_next_label') || t('showcaseNext')"
        type="button"
        @click="move(-1)"
      >
        <svg class="flip-rtl" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M 10 3 L 5 8 L 10 13" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </template>

    <!-- Counter if > 8 items, dots if 2..8 items -->
    <div v-if="filteredProjects.length > 8" class="showcase-counter">
      <bdi dir="ltr">{{ pad2(idx + 1) }} / {{ pad2(filteredProjects.length) }}</bdi>
    </div>
    <div v-else-if="filteredProjects.length > 1" class="showcase-dots">
      <span
        v-for="(_, i) in filteredProjects"
        :key="i"
        :class="{ active: i === idx }"
        @click="go(i)"
      />
    </div>
  </div>
</template>
