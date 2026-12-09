<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import type { SkillsSlideData } from "~/types/site"

const props = defineProps<{
  settings: Record<string, string>
  active: boolean
}>()

const { lang, t, ts } = useLang()

const SKILL_KEYS: Record<string, string> = {
  'Content Writing': 'skillGroupWriting',
  'Content Strategy': 'skillGroupStrategy',
  'Creative Thinking': 'skillGroupCreative',
  'Research & Planning': 'skillGroupResearch',
  'SEO Articles': 'skillSeoArticles',
  'Website Content': 'skillWebsiteContent',
  'Social Media Copywriting': 'skillSocialCopy',
  'Captions & Scripts': 'skillCaptions',
  'Advertising Copy': 'skillAdCopy',
  'Social Media Strategies': 'skillSocialStrategies',
  'Content Plans & Calendars': 'skillContentPlans',
  'Content Pillars': 'skillContentPillars',
  'Audience Research & Personas': 'skillAudienceResearch',
  'Competitor Analysis': 'skillCompetitorAnalysis',
  'Content Proposals': 'skillContentProposals',
  'Content Ideas & Concepts': 'skillIdeas',
  'Campaign Concepts': 'skillCampaignConcepts',
  'Creative Hooks': 'skillHooks',
  'Brand Tone of Voice': 'skillBrandVoice',
  Storytelling: 'skillStorytelling',
  'Visual Direction & Photography Concepts': 'skillVisualDirection',
  'Keyword Research': 'skillKeywordResearch',
  'SEO Research': 'skillSeoResearch',
  'Market & Competitor Research': 'skillMarketResearch',
  'Content Audits': 'skillContentAudits',
}

const SKILL_AR: Record<string, string> = {
  "Social Media Strategies": "استراتيجيات مواقع التواصل الاجتماعي",
  "Content Plans & Calendars": "خطط وتقويمات المحتوى",
  "Audience & Competitor Analysis": "تحليل الجمهور والمنافسين",
  "Website Content": "محتوى المواقع الإلكترونية",
  "Social Media Content": "محتوى مواقع التواصل الاجتماعي",
  "Advertising Campaigns": "الحملات الإعلانية",
  "Market Research": "بحث السوق",
  "Competitor Research": "بحث المنافسين",
  "Content Auditing & Development": "تدقيق المحتوى وتطويره",
  "Content Ideas & Concepts": "أفكار ومفاهيم المحتوى",
  "Creative Hooks": "ابتكار الافتتاحيات الجذابة (Hooks)",
  "Storytelling & Visual Direction": "سرد القصص والتوجيه البصري"
}

function skillText(value: string): string {
  if (lang.value === 'ar' && SKILL_AR[value]) return SKILL_AR[value]
  const key = SKILL_KEYS[value]
  return lang.value === 'ar' && key ? t(key) : value
}

const root = ref<HTMLElement | null>(null)
const isMobile = ref(false)
const activeGroupIndex = ref(0)
let media: MediaQueryList | null = null

const defaultSkills: SkillsSlideData = {
  title: "",
  subtitle: "",
  years_badge: "",
  groups: [],
  footer: "",
  footer_note: "",
}

const skillsData = computed<SkillsSlideData>(() => {
  const parsed = parseJson<Partial<SkillsSlideData> | null>(ts(props.settings, 'skills_slide'), null)
  if (!parsed || !Array.isArray(parsed.groups)) return defaultSkills
  return {
    title: parsed.title ?? "",
    subtitle: parsed.subtitle ?? "",
    years_badge: parsed.years_badge ?? "",
    groups: parsed.groups
      .filter((group) => group && typeof group.title === "string")
      .map((group) => ({
        ...group,
        title: skillText(group.title),
        items: (group.items ?? []).map(skillText),
      })),
    footer: skillText(parsed.footer ?? ""),
    footer_note: skillText(parsed.footer_note ?? parsed.footer ?? ""),
  }
})

const subtitleHtml = computed(() =>
  skillsData.value.subtitle.replace(/(Brief|brief)/g, '<span class="hl-red">$1</span>')
)

function fitNow() {
  nextTick(() => fitAll(root.value ?? document))
}

function syncMobile(event?: MediaQueryListEvent) {
  isMobile.value = event ? event.matches : (media?.matches ?? false)
  fitNow()
}

function toggleGroup(index: number) {
  activeGroupIndex.value = activeGroupIndex.value === index ? -1 : index
  fitNow()
}

watch(() => props.active, (active) => {
  if (active) fitNow()
})

onMounted(() => {
  media = window.matchMedia("(max-width: 900px)")
  syncMobile()
  media.addEventListener("change", syncMobile)
  window.addEventListener("resize", fitNow)
  if (document.fonts?.ready) document.fonts.ready.then(fitNow)
})

onBeforeUnmount(() => {
  media?.removeEventListener("change", syncMobile)
  window.removeEventListener("resize", fitNow)
})
</script>

<template>
  <div ref="root" class="detail panel skills-root">
    <div class="skills-card fit" data-max="24" data-min="11">
      <div class="skills-header">
        <h2>{{ skillsData.title }}</h2>
        <p class="skills-subtitle" v-html="subtitleHtml" />
        <span class="skills-badge"><bdi dir="ltr">{{ skillsData.years_badge }}</bdi></span>
      </div>

      <!-- Desktop: 2x2 Grid with all items -->
      <div v-if="!isMobile" class="skills-grid">
        <div
          v-for="group in skillsData.groups"
          :key="group.number"
          class="skills-group"
        >
          <div class="skills-group-title">
            <span class="group-name">{{ group.title }}</span>
            <span class="group-sep" aria-hidden="true">|</span>
            <span class="group-num"><bdi dir="ltr">{{ group.number }}</bdi></span>
          </div>
          <ul class="skills-group-items">
            <li v-for="item in group.items" :key="item">{{ item }}</li>
          </ul>
        </div>
      </div>

      <!-- Mobile: 2x2 Category Buttons + Drawer -->
      <div v-else class="skills-mobile-container">
        <div class="skills-grid-mobile-header" role="tablist" :aria-label="t('skillsAria')">
          <button
            v-for="(group, idx) in skillsData.groups"
            :key="group.number"
            class="skills-tab-btn"
            :class="{ on: activeGroupIndex === idx }"
            role="tab"
            :aria-selected="activeGroupIndex === idx"
            @click="toggleGroup(idx)"
          >
            {{ group.title }} | <bdi dir="ltr">{{ group.number }}</bdi>
          </button>
        </div>

        <div
          v-if="activeGroupIndex >= 0 && skillsData.groups[activeGroupIndex]"
          class="skills-mobile-drawer"
          role="tabpanel"
        >
          <ul class="skills-group-items">
            <li
              v-for="item in skillsData.groups[activeGroupIndex]!.items"
              :key="item"
            >
              {{ item }}
            </li>
          </ul>
        </div>
      </div>

      <div
        v-if="skillsData.footer_note"
        class="skills-footer"
        v-html="skillsData.footer_note"
      />
    </div>
  </div>
</template>
