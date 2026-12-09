<script setup lang="ts">
import type { SlideDef } from '~/types/site'

const props = withDefaults(defineProps<{
  slides: SlideDef[]
  current: number
  dragOffset?: number
  dragging?: boolean
}>(), {
  dragOffset: 0,
  dragging: false,
})

defineSlots<{
  default(props: { slide: SlideDef; index: number; active: boolean }): unknown
}>()

function slideClass(slide: SlideDef) {
  if (slide.type === 'portfolio') return 'portfolio'
  if (slide.type === 'cover') return 'cover'
  if (slide.type === 'board') return 'board'
  if (slide.type === 'final') return 'final-slide'
  if (slide.type === 'skills') return 'skills-slide'
  if (slide.type === 'about') return 'about-slide'
  return ''
}
</script>

<template>
  <div
    class="deck"
    :class="{ 'is-dragging': props.dragging }"
    :style="`--deck-index: ${props.current}; --deck-drag: ${props.dragOffset}px`"
  >
    <section
      v-for="(slide, index) in props.slides"
      :key="`${slide.type}-${slide.slug || index}`"
      class="slide"
      :class="[slideClass(slide), { active: index === props.current }]"
      :aria-hidden="index !== props.current"
    >
      <slot :slide="slide" :index="index" :active="index === props.current" />
    </section>
  </div>
</template>
