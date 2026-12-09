<script setup lang="ts">
import type { Brand } from '~/types/site'

const props = defineProps<{
  brands: Brand[]
  active?: boolean
}>()

const { lang, t, ts } = useLang()

function brandName(brand: Brand) {
  return lang.value === 'en' && brand.name_en?.trim() ? brand.name_en : brand.name
}

const list = computed(() => props.brands.filter((b) => b.published !== false))
</script>

<template>
  <div
    v-if="list.length"
    class="brand-logo-strip chapter-brands"
    role="list"
    :aria-label="t('brandSection')"
  >
    <span
      v-for="brand in list"
      :key="brand.id"
      class="brand-logo-btn chapter-brand-chip"
      role="listitem"
    >
      <img
        v-if="brand.logo_path"
        :src="brand.logo_path"
        :alt="brandName(brand)"
        class="brand-logo-img"
        loading="lazy"
      />
      <span v-else class="brand-logo-text">{{ brandName(brand) }}</span>
    </span>
  </div>
</template>
