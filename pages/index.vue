<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import '~/assets/css/site.css'
import type { Brand, Chapter, SlideDef } from '~/types/site'

const { lang, dir, switching, t, ts } = useLang()

const { data, error } = await usePublicSite()

if (error.value) {
  throw createError({
    statusCode: 500,
    statusMessage: error.value.message || t('loadError'),
  })
}

const chapters = computed<Chapter[]>(() => data.value?.chapters ?? [])
const brands = computed<Brand[]>(() => data.value?.brands ?? [])
const settings = computed<Record<string, string>>(() => data.value?.settings ?? {})
/** Translated site_setting for the active language (falls back to Arabic). */
const S = (key: string) => ts(settings.value, key)
const slides = computed<SlideDef[]>(() => buildSlides(chapters.value))
const firstChapterIndex = computed(() => slides.value.findIndex((slide) => slide.type === 'chapter'))
const boardIndex = computed(() => slides.value.findIndex((slide) => slide.type === 'board'))

const client = useSupabaseClient()
// Local fallback shown on the cover card until a photo is uploaded via /admin/settings
const DEFAULT_PROFILE_PHOTO = '/avatar.jpeg'
const profilePhotoUrl = computed(() => {
  const path = settings.value.profile_image_path?.trim()
  if (!path) return DEFAULT_PROFILE_PHOTO
  if (/^https?:\/\//i.test(path)) return path
  // Paths starting with "/" are local assets served from /public
  if (path.startsWith('/')) return path
  return client.storage.from('project-images').getPublicUrl(path).data.publicUrl
})

const route = useRoute()
const current = ref(0)

const loading = ref(true)
const dragOffset = ref(0)
const dragging = ref(false)
let loaderTimer: ReturnType<typeof setTimeout> | null = null
let wheelLock = false
let wheelTimer: ReturnType<typeof setTimeout> | null = null
let touchStartX: number | null = null
let touchStartY: number | null = null
let touchAxis: 'x' | 'y' | null = null
let suppressSwipeClick = false
let suppressClickTimer: ReturnType<typeof setTimeout> | null = null

const seoTitle = computed(() => S('seo_title') || t('seoTitle'))
const seoDescription = computed(() => S('seo_description') || t('seoDescription'))
const ogTitle = computed(() => S('og_title') || S('seo_title') || t('ogTitle'))
const ogDescription = computed(() => S('og_description') || S('seo_description') || t('ogDescription'))

useHead({
  htmlAttrs: {
    lang,
    dir,
    class: computed(() => (lang.value === 'ar' ? 'lang-ar' : 'lang-en')),
  },
})

useSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle,
  ogDescription,
  ogType: 'website',
})

const whatsappHref = computed(() => {
  const value = settings.value.whatsapp?.trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  const digits = value.replace(/\D/g, '')
  return digits ? `https://wa.me/${digits}` : ''
})

const contactHref = computed(() => {
  if (whatsappHref.value) return whatsappHref.value
  const email = settings.value.email?.trim()
  return email ? `mailto:${email}` : ''
})

function fitNow() {
  nextTick(() => fitAll(document))
}

function syncHash() {
  if (!import.meta.client) return
  const slug = slides.value[current.value]?.slug
  const url = slug ? `#${slug}` : `${window.location.pathname}${window.location.search}`
  window.history.replaceState(window.history.state, '', url)
}

function go(index: number) {
  if (switching.value) return
  const max = Math.max(0, slides.value.length - 1)
  current.value = Math.min(max, Math.max(0, index))
  syncHash()
  fitNow()
}

function openChapter(slug: string) {
  const index = slideIndexForSlug(slides.value, slug)
  if (index >= 0) go(index)
}

function openFromHash() {
  const slug = window.location.hash.replace(/^#/, '')
  const index = slideIndexForSlug(slides.value, slug)
  if (index >= 0) {
    current.value = index
    fitNow()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (switching.value) return
  const target = event.target as HTMLElement | null
  const tag = target?.tagName ?? ''
  if (/INPUT|TEXTAREA|SELECT/.test(tag) || target?.isContentEditable) return
  if (event.metaKey || event.ctrlKey || event.altKey) return

  if (event.key === 'ArrowDown' || event.key === 'PageDown') {
    event.preventDefault()
    go(current.value + 1)
  } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
    event.preventDefault()
    go(current.value - 1)
  } else if (event.key === ' ' && !/BUTTON|A/.test(tag)) {
    event.preventDefault()
    go(current.value + 1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    go(0)
  } else if (event.key === 'End') {
    event.preventDefault()
    go(slides.value.length - 1)
  }
}

function onWheel(event: WheelEvent) {
  if (switching.value || wheelLock) return
  if (Math.abs(event.deltaY) < 40) return
  wheelLock = true
  if (wheelTimer) clearTimeout(wheelTimer)
  wheelTimer = setTimeout(() => {
    wheelLock = false
  }, 800)
  go(event.deltaY > 0 ? current.value + 1 : current.value - 1)
}

function onTouchStart(event: TouchEvent) {
  if (switching.value) return
  dragOffset.value = 0
  dragging.value = false
  touchAxis = null
  suppressSwipeClick = false
  if (suppressClickTimer) {
    clearTimeout(suppressClickTimer)
    suppressClickTimer = null
  }
  if (event.touches.length > 1) {
    touchStartX = null
    touchStartY = null
    return
  }
  const touch = event.touches[0]
  touchStartX = touch?.clientX ?? null
  touchStartY = touch?.clientY ?? null
}

function onTouchMove(event: TouchEvent) {
  if (switching.value || touchStartX === null || touchStartY === null) return
  const touch = event.touches[0]
  if (!touch) return
  const dx = touch.clientX - touchStartX
  const dy = touch.clientY - touchStartY

  if (!touchAxis) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
    touchAxis = Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x'
  }
  if (touchAxis !== 'y') return

  const atStart = current.value === 0 && dy > 0
  const atEnd = current.value === slides.value.length - 1 && dy < 0
  dragOffset.value = atStart || atEnd ? dy * 0.25 : dy
  dragging.value = true
  suppressSwipeClick = true
  if (suppressClickTimer) clearTimeout(suppressClickTimer)
  suppressClickTimer = setTimeout(() => {
    suppressSwipeClick = false
  }, 500)
}

function onTouchEnd(event: TouchEvent) {
  const startX = touchStartX
  const startY = touchStartY
  const axis = touchAxis
  const touch = event.changedTouches[0]

  touchStartX = null
  touchStartY = null
  touchAxis = null
  dragging.value = false
  dragOffset.value = 0

  if (axis !== 'y' || startX === null || startY === null || !touch) return
  const dx = touch.clientX - startX
  const dy = touch.clientY - startY
  if (Math.abs(dy) < 60 || Math.abs(dy) <= Math.abs(dx)) return
  go(dy < 0 ? current.value + 1 : current.value - 1)
}

function onTouchCancel() {
  touchStartX = null
  touchStartY = null
  touchAxis = null
  dragging.value = false
  dragOffset.value = 0
  suppressSwipeClick = false
}

function onClickCapture(event: MouseEvent) {
  if (!suppressSwipeClick) return
  suppressSwipeClick = false
  if (suppressClickTimer) {
    clearTimeout(suppressClickTimer)
    suppressClickTimer = null
  }
  event.preventDefault()
  event.stopPropagation()
}

function onCvClick(event: MouseEvent) {
  if (!settings.value.cv_url) event.preventDefault()
}

function onContactClick(event: MouseEvent) {
  if (!contactHref.value) event.preventDefault()
}

let lastViewportW = 0
let lastViewportH = 0

function onResize() {
  const w = window.innerWidth
  const h = window.innerHeight
  // Mobile URL bars resize the viewport by ~60-110px while scrolling. Ignore
  // those small height-only changes so the board does not re-fit repeatedly.
  if (w === lastViewportW && Math.abs(h - lastViewportH) < 140) return
  lastViewportW = w
  lastViewportH = h
  fitNow()
}

watch(current, fitNow)
watch(lang, () => nextTick(fitNow))

onMounted(() => {
  // Resolve the deep link after hydration: setting `current` during setup
  // would make the client render a different slide than the server and the
  // deck would keep the server side transform.
  const initialSlug = route.hash.replace(/^#/, '')
  const initialIndex = slideIndexForSlug(slides.value, initialSlug)
  if (initialIndex >= 0 && initialIndex !== current.value) {
    current.value = initialIndex
  }
  loaderTimer = setTimeout(() => {
    loading.value = false
  }, 600)
  window.addEventListener('hashchange', openFromHash)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('wheel', onWheel, { passive: true })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchmove', onTouchMove, { passive: true })
  window.addEventListener('touchend', onTouchEnd, { passive: true })
  window.addEventListener('touchcancel', onTouchCancel)
  window.addEventListener('click', onClickCapture, true)
  lastViewportW = window.innerWidth
  lastViewportH = window.innerHeight
  window.addEventListener('resize', onResize)
  if (document.fonts?.ready) document.fonts.ready.then(fitNow)
  fitNow()
})

onBeforeUnmount(() => {
  if (loaderTimer) clearTimeout(loaderTimer)
  if (wheelTimer) clearTimeout(wheelTimer)
  if (suppressClickTimer) clearTimeout(suppressClickTimer)
  window.removeEventListener('hashchange', openFromHash)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('wheel', onWheel)
  window.removeEventListener('touchstart', onTouchStart)
  window.removeEventListener('touchmove', onTouchMove)
  window.removeEventListener('touchend', onTouchEnd)
  window.removeEventListener('touchcancel', onTouchCancel)
  window.removeEventListener('click', onClickCapture, true)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="site-root">
    <div id="loader" :class="{ done: !loading }">
      <div class="dice-loader"><i /></div>
      <div class="text">{{ S('loader_text') || t('loading') }}</div>
    </div>

    <ClientOnly>
      <BoardScene
        :chapters="chapters"
        :settings="settings"
        :current="current"
        :lang="lang"
        @select="openChapter"
      />
      <template #fallback>
        <div class="board-fallback" aria-hidden="true" />
      </template>
    </ClientOnly>

    <div class="vignette" />

    <div
      class="cover-curtain"
      :class="{ 'is-visible': slides[current]?.type === 'portfolio' }"
      aria-hidden="true"
    />

    <div class="overlay">
      <div v-if="slides[current]?.type === 'board'" class="board-hint panel">
        <div class="bh-lead-row">
          <svg class="bh-spark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20 L10 14 M3 12 L8 10 M13 3 L15 8" />
          </svg>
          <span class="bh-lead">{{ S('board_hint_lead') || t('boardHintLead') }}</span>
          <svg class="bh-spark bh-spark--flip" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20 L10 14 M3 12 L8 10 M13 3 L15 8" />
          </svg>
        </div>
        <div class="bh-marker-row">
          <span class="bh-marker">{{ S('board_hint_highlight') || t('boardHintMarker') }}</span>
          <svg class="bh-die" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
            <circle cx="8.4" cy="8.4" r="1.5" />
            <circle cx="15.6" cy="8.4" r="1.5" />
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="8.4" cy="15.6" r="1.5" />
            <circle cx="15.6" cy="15.6" r="1.5" />
          </svg>
        </div>
        <p class="bh-body">{{ S('board_hint_body') || t('boardHintBody') }}</p>
        <span class="bh-cta">{{ S('board_hint_cta') || t('boardHintCta') }}</span>
      </div>
      <JourneyTrack
        :chapters="chapters"
        :settings="settings"
        :current="current"
        :first-chapter-index="firstChapterIndex"
        :board-index="boardIndex"
        @navigate="go"
      />
    </div>

    <Deck
      :slides="slides"
      :current="current"
      :drag-offset="dragOffset"
      :dragging="dragging"
    >
      <template #default="{ slide, active }">
        <PortfolioSlide
          v-if="slide.type === 'portfolio'"
          :settings="settings"
          :photo-url="profilePhotoUrl"
        />

        <div v-else-if="slide.type === 'cover'" class="cover-content fit" data-max="23" data-min="11">
          <span class="pre">{{ S('cover_pre') || t('coverPre') }}</span>
          <h1>
            <span class="l1">{{ S('cover_line1') || t('coverLine1') }}</span>
            <span class="l2">
              <span class="cover-sparkle s-right" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M12 2L14 9L21 12L14 15L12 22L10 15L3 12L10 9L12 2Z" fill="var(--yellow)" />
                </svg>
              </span>
              {{ S('cover_line2') || t('coverLine2') }}
              <span class="cover-sparkle s-left" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M12 2L14 9L21 12L14 15L12 22L10 9L12 2Z" fill="var(--yellow)" />
                </svg>
              </span>
            </span>
            <span class="l3">{{ S('cover_line3') || t('coverLine3') }}</span>
          </h1>
          <p class="lede" v-html="S('cover_lede_1')" />
          <p class="lede" v-html="S('cover_lede_2')" />
          <button class="btn-start" type="button" @click="go(current + 1)">
            {{ S('cover_cta') || t('coverCta') }}
            <svg class="flip-rtl" width="20" height="14" viewBox="0 0 20 14" fill="none">
              <path
                d="M 19 7 L 1 7 M 1 7 L 7 1 M 1 7 L 7 13"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <SkillsSlide
          v-else-if="slide.type === 'skills'"
          :settings="settings"
          :active="active"
        />

        <div v-else-if="slide.type === 'about'" class="about-card panel">
          <h2>{{ S('about_heading') || t('aboutHeading') }}</h2>
          <div
            class="about-body fit"
            data-max="22"
            data-min="12"
            v-html="S('about_body_html')"
          />
          <a
            class="cv-btn"
            :href="settings.cv_url || 'https://canva.link/o02s2t94hyko160'"
            target="_blank"
            rel="noopener noreferrer"
            @click="onCvClick"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M 3 2 L 11 2 L 13 4 L 13 14 L 3 14 Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              <line x1="5" y1="7" x2="11" y2="7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              <line x1="5" y1="10" x2="11" y2="10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
            {{ S('about_cv_label') || t('aboutCv') }}
          </a>
        </div>

        <ChapterSlide
          v-else-if="slide.type === 'chapter' && slide.chapter"
          :chapter="slide.chapter"
          :settings="settings"
          :active="active"
          :brands="brands"
        />

        <BeyondSlide
          v-else-if="slide.type === 'beyond'"
          :settings="settings"
          :active="active"
        />

        <div
          v-else-if="slide.type === 'final'"
          class="final-content panel fit"
          data-max="19"
          data-min="12"
        >
          <h2 v-html="S('final_heading_html') || t('finalHeadingHtml')" />
          <div class="final-body" v-html="S('final_body_html')" />
          <div v-if="S('final_question')" class="question">{{ S('final_question') }}</div>
          <a
            class="btn-contact"
            :href="contactHref || '#'"
            @click="onContactClick"
          >
            {{ S('final_cta') || t('finalCta') }}
            <svg class="flip-rtl" width="20" height="14" viewBox="0 0 20 14" fill="none">
              <path
                d="M 19 7 L 1 7 M 1 7 L 7 1 M 1 7 L 7 13"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            </svg>
          </a>
          <div class="contact-info">
            <a v-if="settings.email" :href="`mailto:${settings.email}`">
              <svg viewBox="0 0 14 14" fill="none">
                <rect x="2" y="3" width="10" height="8" rx="1" stroke="currentColor" stroke-width="1.3" />
                <path d="M 2 4 L 7 8 L 12 4" stroke="currentColor" stroke-width="1.3" fill="none" />
              </svg>
              {{ settings.email }}
            </a>
            <a v-if="whatsappHref" :href="whatsappHref" target="_blank" rel="noopener">
              <svg viewBox="0 0 14 14" fill="none">
                <path
                  d="M 3 2 L 5 2 L 6 5 L 4.5 6 Q 5.5 8.5 8 9.5 L 9 8 L 12 9 L 12 11 Q 12 12 11 12 C 7 12 2 7 2 3 Q 2 2 3 2 Z"
                  stroke="currentColor"
                  stroke-width="1.3"
                  fill="none"
                />
              </svg>
              {{ S('contact_whatsapp_label') || 'WhatsApp' }}
            </a>
            <span v-else>
              <svg viewBox="0 0 14 14" fill="none">
                <path
                  d="M 3 2 L 5 2 L 6 5 L 4.5 6 Q 5.5 8.5 8 9.5 L 9 8 L 12 9 L 12 11 Q 12 12 11 12 C 7 12 2 7 2 3 Q 2 2 3 2 Z"
                  stroke="currentColor"
                  stroke-width="1.3"
                  fill="none"
                />
              </svg>
              {{ S('contact_whatsapp_label') || 'WhatsApp' }}
            </span>
            <a v-if="settings.linkedin" :href="settings.linkedin" target="_blank" rel="noopener">
              <svg viewBox="0 0 14 14" fill="none">
                <rect x="2" y="2" width="10" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3" />
                <line x1="4" y1="6" x2="10" y2="6" stroke="currentColor" stroke-width="1.3" />
                <line x1="4" y1="8.5" x2="10" y2="8.5" stroke="currentColor" stroke-width="1.3" />
              </svg>
              {{ S('contact_linkedin_label') || 'LinkedIn' }}
            </a>
            <span v-else>
              <svg viewBox="0 0 14 14" fill="none">
                <rect x="2" y="2" width="10" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3" />
                <line x1="4" y1="6" x2="10" y2="6" stroke="currentColor" stroke-width="1.3" />
                <line x1="4" y1="8.5" x2="10" y2="8.5" stroke="currentColor" stroke-width="1.3" />
              </svg>
              {{ S('contact_linkedin_label') || 'LinkedIn' }}
            </span>
          </div>
        </div>
      </template>
    </Deck>

    <LangSwitch />

    <NavBar
      :current="current"
      :total="slides.length"
      :prev-label="S('nav_prev_label') || t('navPrev')"
      :next-label="S('nav_next_label') || t('navNext')"
      @navigate="go"
    />
  </div>
</template>
