<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  settings: Record<string, string>
  photoUrl: string
}>()

const { lang, t, ts } = useLang()

const defaults = computed(() => ({
  title: t('portfolioTitle'),
  name: t('portfolioName'),
  role: t('portfolioRole'),
  tags: t('portfolioTags'),
  line: t('portfolioLine'),
}))

const data = computed(() => {
  const raw = lang.value === 'en'
    ? props.settings.portfolio_slide_en || props.settings.portfolio_slide
    : props.settings.portfolio_slide
  const parsed = parseJson<Partial<{ title: string; name: string; role: string; tags: string; line: string }> | null>(raw, null)
  return {
    title: parsed?.title?.trim() || defaults.value.title,
    name: parsed?.name?.trim() || defaults.value.name,
    role: parsed?.role?.trim() || defaults.value.role,
    tags: parsed?.tags?.trim() || defaults.value.tags,
    line: parsed?.line?.trim() || defaults.value.line,
  }
})

const tags = computed(() =>
  data.value.tags
    .split('·')
    .map((tag) => tag.trim())
    .filter(Boolean),
)

const monogram = computed(() => ts(props.settings, 'id_monogram') || t('monogram'))
const experience = computed(() => ts(props.settings, 'id_tag_1') || t('experience'))
</script>

<template>
  <div class="cover-card">
    <!-- Portrait photo, embedded in the card itself. The frame clips the
         image; the card does not, so the corner ribbons can stick out. -->
    <div class="cover-card-photo">
      <div class="cover-photo-frame">
        <img v-if="props.photoUrl" :src="props.photoUrl" :alt="t('photoAlt')" class="cover-photo-img" />
        <div v-else class="cover-photo-placeholder">
          <span class="photo-monogram">{{ monogram }}</span>
        </div>
      </div>
      <span class="photo-ribbon photo-ribbon--experience">{{ experience }}</span>
      <span class="photo-ribbon photo-ribbon--role">{{ data.role }}</span>
    </div>

    <div class="cover-card-body portfolio-content fit" data-max="24" data-min="12">
      <h1 class="portfolio-title">{{ data.title }}</h1>
      <div class="portfolio-name">{{ data.name }}</div>
      <div class="portfolio-tags">
        <span v-for="tag in tags" :key="tag">{{ tag }}</span>
      </div>
      <p class="lede">{{ data.line }}</p>
    </div>
  </div>
</template>
