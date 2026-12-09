<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue"
import * as THREE from "three"
import type { Chapter, SlideDef } from "~/types/site"
import type { Lang } from "~/composables/useLang"

const props = defineProps<{
  chapters: Chapter[]
  settings: Record<string, string>
  current: number
  lang: Lang
}>()

const emit = defineEmits<{ select: [slug: string]; ready: [] }>()

const { t: uiT, tr, ts } = useLang()

interface BoardStop {
  square: number
  slug: string
  kind: string
  label: string
  title: string
  target: number | null
}

interface SnakeDef {
  head: number
  tail: number
  colorKey: "red" | "green" | "blue"
  seed: number
}

interface DecorSnake {
  head: number
  tail: number
  seed?: number
}

interface LadderDef {
  start: number
  end: number
  slug: string
}

interface CamPreset {
  // `three` is intentionally untyped in this project (see types/three.d.ts).
  pos: any
  look: any
  fov?: number
}

const B = 40
// Phone boards start almost square (mockup) and grow only as tall as the real
// space left between the card and the nav allows, capped at 1.3 h/w.
const MOBILE_RATIO_MIN = 1.1
const MOBILE_RATIO_MAX = 1.45
let mobileRatio = MOBILE_RATIO_MIN
let texW = 1280
let texH = 1280
let cellW = texW / 10
let cellH = texH / 10
let U = cellW / 256
let BW = B
let BH = B
let mobileMode = false
let frameHalfX = B / 2 + 1.9
let frameHalfZ = B / 2 + 1.9
const fitCamera = new THREE.PerspectiveCamera(42, 1, 1, 400)

const canvasRef = ref<HTMLCanvasElement | null>(null)
const failed = ref(false)
const sceneReady = ref(false)
const tooltip = reactive({
  show: false,
  x: 0,
  y: 0,
  number: "",
  name: "",
})

const slides = computed<SlideDef[]>(() => buildSlides(props.chapters))

const LABEL_KEYS: Record<string, string> = {
  news: "labelNews",
  seo: "labelSeo",
  website: "labelWebsite",
  social: "labelSocial",
  offline: "labelOffline",
  billboards: "labelBillboards",
  video: "labelVideo",
  final: "labelFinal",
}

/** Compact names drawn inside the yellow tiles; tooltips keep the full name. */
const SHORT_LABEL_KEYS: Record<string, string> = {
  news: "shortNews",
  seo: "shortSeo",
  website: "shortWebsite",
  social: "shortSocial",
  offline: "shortOffline",
  billboards: "shortBillboards",
  video: "shortVideo",
}

function shortLabelFor(slug: string): string {
  const key = SHORT_LABEL_KEYS[slug]
  return key ? uiT(key) : labels.value[slug] || ""
}

const labels = computed<Record<string, string>>(() => {
  const raw =
    props.lang === "en"
      ? props.settings.board_labels_en || props.settings.board_labels
      : props.settings.board_labels
  const parsed = parseJson<Record<string, string>>(raw, {})
  if (props.lang === "en") {
    for (const [slug, key] of Object.entries(LABEL_KEYS)) {
      if (!parsed[slug]) parsed[slug] = uiT(key)
    }
  }
  return parsed
})

function boardExtras() {
  const raw =
    props.lang === "en"
      ? props.settings.board_extra_squares_en || props.settings.board_extra_squares
      : props.settings.board_extra_squares
  return extraSquares({ board_extra_squares: raw })
}

let stops: BoardStop[] = []
let stopsBySquare = new Map<number, BoardStop>()
const tileScales = new Map<number, number>()

function buildStops() {
  stops = []
  const extras = boardExtras()
  for (const chapter of [...props.chapters].sort((a, b) => a.position - b.position)) {
    const chapterExtras = extras.filter((row) => row.chapter_slug === chapter.slug)
    const fallbackKey = LABEL_KEYS[chapter.slug]
    const label = fallbackKey
      ? uiT(fallbackKey)
      : labels.value[chapter.slug] || tr(chapter, "title")
    const fullTitle = chapter.slug === "video" ? uiT("tooltipVideo") : label

    stops.push({
      square: chapter.square_number,
      slug: chapter.slug,
      kind: chapter.kind,
      label,
      title: fullTitle,
      target: chapter.target_square,
    })

    chapterExtras.forEach((row) => {
      if (stops.some((stop) => stop.square === row.square)) return
      stops.push({
        square: row.square,
        slug: chapter.slug,
        kind: "normal",
        label: props.lang === "en" && row.label_en?.trim() ? row.label_en : row.label,
        title: label,
        target: null,
      })
    })
  }
  stopsBySquare = new Map(stops.map((stop) => [stop.square, stop]))
}

buildStops()

function boardText(key: string, localeKey: string): string {
  return ts(props.settings, key) || uiT(localeKey)
}

const KIND_LOCALE_KEYS: Record<string, string> = {
  ladder: "kindLadder",
  snake: "kindSnake",
  normal: "kindNormal",
  end: "kindEnd",
}

function kindText(kind: string): string {
  return ts(props.settings, `kind_${kind}`) || uiT(KIND_LOCALE_KEYS[kind] ?? "kindNormal")
}

const ladders: LadderDef[] = props.chapters
  .filter((chapter) => chapter.kind === "ladder" && chapter.target_square)
  .map((chapter) => ({
    start: chapter.square_number,
    end: chapter.target_square as number,
    slug: chapter.slug,
  }))

const storySnakes: SnakeDef[] = props.chapters
  .filter((chapter) => chapter.kind === "snake" && chapter.target_square)
  .map((chapter) => ({
    head: chapter.square_number,
    tail: chapter.target_square as number,
    colorKey: "red",
    seed: 0.6,
  }))

const decorSnakes: SnakeDef[] = parseJson<DecorSnake[]>(props.settings.board_decor_snakes, [])
  .filter((snake) => snake.head >= 1 && snake.head <= 100 && snake.tail >= 1 && snake.tail <= 100)
  .map((snake) => ({
    head: snake.head,
    tail: snake.tail,
    colorKey: snake.head === 87 ? "blue" : "green",
    seed: snake.seed ?? 1.9,
  }))

const allSnakes = [...storySnakes, ...decorSnakes]

const tokens: Record<string, string> = {}

function readTokens() {
  if (typeof window === "undefined") return
  const s = getComputedStyle(document.documentElement)
  const names = [
    "navy", "navy-deep", "navy-line", "white", "muted",
    "yellow", "yellow-deep", "green", "green-deep", "green-text",
    "red", "red-text", "blue", "sky", "purple", "purple-light"
  ]
  for (const name of names) {
    tokens[name] = s.getPropertyValue(`--${name}`).trim()
  }
}

let renderer: any = null
let scene: any = null
let camera: any = null
let boardMesh: any = null
let frameMesh: any = null
let lipMesh: any = null
let token: any = null
let dust: any = null
let tokenPos = new THREE.Vector3()
let tokenTarget = new THREE.Vector3()
let camPosT = new THREE.Vector3()
let camLookT = new THREE.Vector3()
let camLook = new THREE.Vector3()
let currentSlide = props.current
let hoverSq: number | null = null
let raycaster: any = null
let pointer = new THREE.Vector2()
let routeTimers: ReturnType<typeof setTimeout>[] = []
let raf = 0
let disposed = false
let readySent = false
let t = 0
let boardEnteredAt = 0
let boardHasAppeared = false
let resizeObserver: ResizeObserver | null = null
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let lastViewportW = 0
let lastViewportH = 0

const isMobile = () => window.innerWidth < 900

function sqRC(n: number) {
  const r = Math.floor((n - 1) / 10)
  const i = (n - 1) % 10
  return { r, col: r % 2 === 0 ? 9 - i : i }
}

/**
 * Single source of truth for a square's position: ladders, snakes, the pawn,
 * labels all use this. `cellW`/`cellH` differ on phones, where the
 * cells are portrait, so nothing is computed from a square assumption.
 */
function cellToXY(n: number) {
  const { r, col } = sqRC(n)
  return {
    r,
    col,
    x: (col + 0.5) * cellW,
    y: texH - (r + 0.5) * cellH,
  }
}

function cellToWorld(n: number) {
  const p = cellToXY(n)
  return new THREE.Vector3((p.x / texW - 0.5) * BW, 0, (p.y / texH - 0.5) * BH)
}

/** Board h/w derived from the real space between the card and the nav. */
function mobileBoardRatio() {
  const rect = mobileRect()
  const w = Math.max(1, rect.right - rect.left)
  const h = Math.max(1, rect.bottom - rect.top)
  return Math.min(MOBILE_RATIO_MAX, Math.max(MOBILE_RATIO_MIN, h / w))
}

/** Texture + plane dimensions for the current viewport. */
function configureBoard() {
  mobileMode = window.innerWidth < 900
  const maxTex = renderer?.capabilities?.maxTextureSize ?? 4096

  if (mobileMode) {
    mobileRatio = mobileBoardRatio()
    texW = Math.min(2048, maxTex)
    texH = Math.round(texW * mobileRatio)
    if (texH > maxTex) {
      texH = maxTex
      texW = Math.round(texH / mobileRatio)
    }
  } else {
    const size = Math.min(4096, Math.max(2048, maxTex))
    texW = size
    texH = size
  }

  cellW = texW / 10
  cellH = texH / 10
  U = cellW / 256
  BW = B
  BH = B * (texH / texW)
  frameHalfX = BW / 2 + 1.9
  frameHalfZ = BH / 2 + 1.9
}

function uvToSq(uu: number, vv: number) {
  const col = Math.min(9, Math.max(0, Math.floor(uu * 10)))
  const rowTop = Math.min(9, Math.max(0, Math.floor((1 - vv) * 10)))
  const r = 9 - rowTop
  const i = r % 2 === 0 ? 9 - col : col
  return r * 10 + i + 1
}

function mid(a: number, b: number) {
  return cellToWorld(a).add(cellToWorld(b)).multiplyScalar(0.5)
}

function routeForSlide(index: number): number[] {
  const slide = slides.value[index]
  if (!slide) return [1]
  if (slide.type === "cover" || slide.type === "portfolio" || slide.type === "skills" || slide.type === "about" || slide.type === "board") {
    return [1]
  }
  if (slide.slug === "news") return [3, 22]
  if (slide.slug === "seo") return [38, 14]
  if (slide.slug === "website") return [16, 47]
  if (slide.slug === "social") return [49, 78]
  if (slide.slug === "offline") return [83]
  if (slide.slug === "billboards") return [83, 88]
  if (slide.slug === "video") return [88, 94]
  if (slide.slug === "beyond") return [94]
  if (slide.slug === "final") return [100]

  if (slide.chapter) {
    const route = [slide.chapter.square_number]
    if (slide.chapter.target_square) route.push(slide.chapter.target_square)
    return route
  }
  return [1]
}

function delaysForSlide(index: number): number[] {
  const route = routeForSlide(index)
  if (route.length > 1) return [0, 1300]
  return route.map(() => 0)
}

let lastCardBottom: number | null = null

function mobileRect() {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const navRect = document.querySelector<HTMLElement>(".nav")?.getBoundingClientRect()
  const cardRect = document.querySelector<HTMLElement>(".board-hint")?.getBoundingClientRect()
  if (cardRect) lastCardBottom = cardRect.bottom
  return {
    left: 6,
    right: vw - 6,
    top: cardRect ? cardRect.bottom + 6 : (lastCardBottom ?? vh * 0.28) + 6,
    bottom: navRect ? navRect.top - 6 : vh - 80,
  }
}

function boardLayoutRect() {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const mobile = vw < 900
  const navRect = document.querySelector<HTMLElement>(".nav")?.getBoundingClientRect()
  const cardRect = document.querySelector<HTMLElement>(".board-hint")?.getBoundingClientRect()

  let left: number
  let right: number
  let top: number
  let bottom: number

  if (mobile) {
    const r = mobileRect()
    left = r.left
    right = r.right
    top = r.top
    bottom = r.bottom
  } else if (props.lang === "en") {
    // English: card on the left, board on the right.
    left = cardRect ? cardRect.right + 10 : vw * 0.45
    right = vw - 10
    top = Math.max(18, vh * 0.03)
    bottom = navRect ? navRect.top - 16 : vh - 110
  } else {
    // Arabic: card on the right, board on the left.
    left = 10
    right = cardRect ? cardRect.left - 10 : vw * 0.55
    top = Math.max(18, vh * 0.03)
    bottom = navRect ? navRect.top - 16 : vh - 110
  }

  const pad = 4
  left += pad
  right -= pad
  top += pad
  bottom -= pad

  if (right - left < 140) {
    left = mobile ? 6 : vw * 0.33
    right = vw - 6
  }
  if (bottom - top < 140) {
    top = mobile ? vh * 0.26 : vh * 0.05
    bottom = vh - 70
  }
  return { left, right, top, bottom }
}

function projectBoardBox(
  target: any,
  dist: number,
  fov: number,
  elev: number,
) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  fitCamera.fov = fov
  fitCamera.aspect = vw / vh
  fitCamera.position.set(
    target.x,
    target.y + dist * Math.sin(elev),
    target.z + dist * Math.cos(elev),
  )
  fitCamera.lookAt(target)
  fitCamera.updateProjectionMatrix()
  fitCamera.updateMatrixWorld()

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  const corners = [
    [-frameHalfX, 0, -frameHalfZ],
    [frameHalfX, 0, -frameHalfZ],
    [frameHalfX, 0, frameHalfZ],
    [-frameHalfX, 0, frameHalfZ],
  ]
  for (const [cx, cy, cz] of corners) {
    const p = new THREE.Vector3(cx, cy, cz).project(fitCamera)
    const x = (p.x * 0.5 + 0.5) * vw
    const y = (-p.y * 0.5 + 0.5) * vh
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return { minX, maxX, minY, maxY }
}

/**
 * Projection-fit solver: keep the whole board (frame included) inside the
 * screen area between the hint card and the nav, then center it there.
 * Binary search finds the closest distance that still fits; a few passes
 * pan the camera target so the projected board is centred in the rect.
 */
function fitBoardCamera(): CamPreset {
  const rect = boardLayoutRect()
  const mobile = window.innerWidth < 900

  // On desktop the board is allowed to grow a little past the measured rect so
  // it fills the space beside the card instead of floating in it.
  if (!mobile) {
    const cx = (rect.left + rect.right) / 2
    const cy = (rect.top + rect.bottom) / 2
    const grow = 1.06
    rect.left = cx - (cx - rect.left) * grow
    rect.right = cx + (rect.right - cx) * grow
    rect.top = cy - (cy - rect.top) * grow
    rect.bottom = cy + (rect.bottom - cy) * grow
  }

  if (mobile && Math.abs(mobileBoardRatio() - mobileRatio) > 0.001) {
    configureBoard()
    rebuildBoard()
  }

  const fov = mobile ? 16 : 43
  const elev = THREE.MathUtils.degToRad(mobile ? 87 : 68)
  const target = new THREE.Vector3(0, 0, 0)
  const rectCx = (rect.left + rect.right) / 2
  const rectCy = (rect.top + rect.bottom) / 2
  let dist = 80

  if (mobile) {
    const solveZ = (d: number) => {
      let lo = -BH
      let hi = BH
      const p = new THREE.Vector3()
      for (let i = 0; i < 22; i++) {
        const z = (lo + hi) / 2
        p.set(0, 0, z)
        if (projectBoardBox(p, d, fov, elev).maxY > rect.bottom - 2) lo = z
        else hi = z
      }
      return (lo + hi) / 2
    }
    let lo = 4
    let hi = 900
    for (let i = 0; i < 26; i++) {
      const midD = (lo + hi) / 2
      target.z = solveZ(midD)
      const box = projectBoardBox(target, midD, fov, elev)
      const fits = box.minX >= rect.left && box.maxX <= rect.right && box.minY >= rect.top
      if (fits) hi = midD
      else lo = midD
    }
    dist = hi
    target.z = solveZ(dist)
  } else {
    for (let pass = 0; pass < 6; pass++) {
      let lo = 4
      let hi = 900
      for (let i = 0; i < 26; i++) {
        const midD = (lo + hi) / 2
        const box = projectBoardBox(target, midD, fov, elev)
        const fits =
          box.minX >= rect.left &&
          box.maxX <= rect.right &&
          box.minY >= rect.top &&
          box.maxY <= rect.bottom
        if (fits) hi = midD
        else lo = midD
      }
      dist = hi

      const box = projectBoardBox(target, dist, fov, elev)
      const bboxW = Math.max(1, box.maxX - box.minX)
      const bboxH = Math.max(1, box.maxY - box.minY)
      const cx = (box.minX + box.maxX) / 2
      const cy = (box.minY + box.maxY) / 2
      target.x -= (rectCx - cx) * (BW / bboxW)
      target.z -= (rectCy - cy) * (BH / bboxH)
      if (Math.abs(rectCx - cx) < 0.5 && Math.abs(rectCy - cy) < 0.5) break
    }
  }

  const pos = new THREE.Vector3(
    target.x,
    target.y + dist * Math.sin(elev),
    target.z + dist * Math.cos(elev),
  )
  return { pos, look: target.clone(), fov }
}

function camFor(index: number): CamPreset {
  const slide = slides.value[index]
  const m = isMobile()
  const V = THREE.Vector3

  if (
    m &&
    (slide?.type === "portfolio" ||
      slide?.type === "cover" ||
      slide?.type === "skills" ||
      slide?.type === "about")
  ) {
    const square =
      slide.type === "portfolio" ? 1 : slide.type === "cover" ? 4 : slide.type === "skills" ? 8 : 12
    const fit = fitBoardCamera()
    const look = fit.look.clone().lerp(cellToWorld(square), 0.22)
    return { pos: look.clone().add(fit.pos.clone().sub(fit.look)), look, fov: fit.fov }
  }

  if (slide?.type === "portfolio" || slide?.type === "cover") {
    return m
      ? { pos: new V(0, 48, 12), look: new V(0, 0, -1) }
      : { pos: new V(-2, 38, 16), look: new V(15, 0, 1) }
  }

  if (slide?.type === "skills") {
    return m
      ? { pos: new V(0, 48, 14), look: new V(0, 0, -1) }
      : { pos: new V(-2, 40, 18), look: new V(11, 0, 0) }
  }

  if (slide?.type === "about") {
    return m
      ? { pos: new V(0, 48, 16), look: new V(0, 0, -2) }
      : { pos: new V(2, 38, 22), look: new V(9, 0, 0) }
  }

  if (slide?.type === "board") {
    return fitBoardCamera()
  }

  const route = routeForSlide(index)
  const a = route[0] ?? 1
  const b = route[route.length - 1] ?? a
  const target = mid(a, b)
  const scale = m ? 1.25 : 1
  return { pos: new V(target.x, 21 * scale, target.z + 15 * scale), look: target }
}

function applySlide(index: number) {
  if (!camera) return
  currentSlide = index
  const next = camFor(index)
  camera.fov = next.fov ?? 50
  camera.updateProjectionMatrix()
  camPosT.copy(next.pos)
  camLookT.copy(next.look)

  if (slides.value[index]?.type === "board") {
    boardEnteredAt = performance.now()
    // First appearance on mobile: place the camera instantly so the board
    // never tweens (or overshoots) while the phone settles its viewport.
    if (isMobile() && !boardHasAppeared) {
      boardHasAppeared = true
      camera.position.copy(next.pos)
      camLook.copy(next.look)
      camera.lookAt(camLook)
    }
  }

  routeTimers.forEach((timer) => clearTimeout(timer))
  routeTimers = []

  const route = routeForSlide(index)
  const delays = delaysForSlide(index)
  route.forEach((square, i) => {
    const delay = (delays[i] ?? 0) + (delays[i] ? 0 : 150)
    routeTimers.push(
      setTimeout(() => {
        tokenTarget.copy(cellToWorld(square))
      }, delay),
    )
  })

  hideTooltip()
}

const LABEL_FONT_STACK = '"IBM Plex Sans Condensed", "IBM Plex Sans Arabic", Arial, sans-serif'

/** Short tile names: at most two readable lines in either language. */
const FORCED_LABEL_LINES: Record<string, string[]> = {
  "social media": ["Social", "Media"],
  "offline marketing": ["Offline", "Marketing"],
  "website content": ["Website", "Content"],
  "video scripts": ["Video", "Scripts"],
  "seo articles": ["SEO", "Articles"],
  "الكتابة الصحفية": ["الكتابة", "الصحفية"],
  "مقالات السيو": ["مقالات", "السيو"],
  "محتوى المواقع": ["محتوى", "المواقع"],
  "السوشيال ميديا": ["السوشيال", "ميديا"],
  "التسويق التقليدي": ["التسويق", "التقليدي"],
  "اللوحات الإعلانية": ["اللوحات", "الإعلانية"],
  "سكريبت الفيديو": ["سكريبت", "الفيديو"],
}

const MOBILE_FORCED_LABEL_LINES: Record<string, string[]> = {
  ...FORCED_LABEL_LINES,
}

function forcedLabelLines(text: string): string[] | null {
  const key = text.replace(/\s+/g, " ").trim().toLowerCase()
  const map = mobileMode ? MOBILE_FORCED_LABEL_LINES : FORCED_LABEL_LINES
  return map[key] ?? null
}

function wrapLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  maxWidth: number,
): string[] {
  ctx.font = `700 ${size}px ${LABEL_FONT_STACK}`
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (!line || ctx.measureText(test).width <= maxWidth) {
      line = test
    } else {
      lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines
}

function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  g.beginPath()
  g.moveTo(x + radius, y)
  g.lineTo(x + w - radius, y)
  g.quadraticCurveTo(x + w, y, x + w, y + radius)
  g.lineTo(x + w, y + h - radius)
  g.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  g.lineTo(x + radius, y + h)
  g.quadraticCurveTo(x, y + h, x, y + h - radius)
  g.lineTo(x, y + radius)
  g.quadraticCurveTo(x, y, x + radius, y)
  g.closePath()
}

/** Small, high-contrast pictogram inside each yellow story tile. */
function drawCellIcon(
  g: CanvasRenderingContext2D,
  square: number,
  cx: number,
  cy: number,
  size: number,
) {
  const s = size
  g.save()
  g.strokeStyle = tokens["navy"]
  g.fillStyle = tokens["navy"]
  g.lineWidth = Math.max(1.4, s * 0.11)
  g.lineCap = "round"
  g.lineJoin = "round"

  switch (square) {
    case 3: {
      // Journalistic writing: pen nib.
      g.beginPath()
      g.moveTo(cx - s * 0.34, cy + s * 0.44)
      g.lineTo(cx + s * 0.16, cy - s * 0.42)
      g.lineTo(cx + s * 0.42, cy - s * 0.16)
      g.lineTo(cx - s * 0.08, cy + s * 0.54)
      g.closePath()
      g.stroke()
      g.beginPath()
      g.moveTo(cx - s * 0.3, cy + s * 0.38)
      g.lineTo(cx - s * 0.02, cy + s * 0.3)
      g.stroke()
      break
    }
    case 38: {
      // SEO: target / bullseye like the mockup.
      g.beginPath()
      g.arc(cx, cy, s * 0.4, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.arc(cx, cy, s * 0.25, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.arc(cx, cy, s * 0.1, 0, Math.PI * 2)
      g.fill()
      break
    }
    case 16: {
      // Website content: document sheet.
      g.strokeRect(cx - s * 0.27, cy - s * 0.4, s * 0.54, s * 0.8)
      for (let i = 0; i < 3; i++) {
        const ly = cy - s * 0.2 + i * s * 0.19
        g.beginPath()
        g.moveTo(cx - s * 0.13, ly)
        g.lineTo(cx + s * 0.13, ly)
        g.stroke()
      }
      break
    }
    case 49: {
      // Social media: facebook f + instagram square.
      g.font = `900 ${s * 0.62}px Alexandria, Arial, sans-serif`
      g.textAlign = "center"
      g.textBaseline = "middle"
      g.fillText("f", cx - s * 0.2, cy + s * 0.02)
      const bx = cx + s * 0.08
      const by = cy - s * 0.22
      const bw = s * 0.46
      g.strokeRect(bx, by, bw, bw)
      g.beginPath()
      g.arc(bx + bw / 2, by + bw / 2, bw * 0.22, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.arc(bx + bw * 0.78, by + bw * 0.22, bw * 0.045, 0, Math.PI * 2)
      g.fill()
      break
    }
    case 83: {
      // Offline marketing: megaphone.
      g.beginPath()
      g.moveTo(cx - s * 0.42, cy + s * 0.02)
      g.lineTo(cx + s * 0.06, cy - s * 0.34)
      g.lineTo(cx + s * 0.06, cy + s * 0.3)
      g.lineTo(cx - s * 0.42, cy + s * 0.2)
      g.closePath()
      g.fill()
      g.beginPath()
      g.moveTo(cx - s * 0.24, cy + s * 0.26)
      g.lineTo(cx - s * 0.16, cy + s * 0.48)
      g.stroke()
      g.beginPath()
      g.moveTo(cx + s * 0.2, cy - s * 0.18)
      g.quadraticCurveTo(cx + s * 0.34, cy - s * 0.02, cx + s * 0.2, cy + s * 0.14)
      g.stroke()
      break
    }
    case 88: {
      // Billboards: billboard on two posts.
      g.strokeRect(cx - s * 0.44, cy - s * 0.38, s * 0.88, s * 0.48)
      g.beginPath()
      g.moveTo(cx - s * 0.2, cy + s * 0.1)
      g.lineTo(cx - s * 0.24, cy + s * 0.44)
      g.moveTo(cx + s * 0.2, cy + s * 0.1)
      g.lineTo(cx + s * 0.24, cy + s * 0.44)
      g.stroke()
      g.beginPath()
      g.moveTo(cx - s * 0.28, cy - s * 0.16)
      g.lineTo(cx + s * 0.02, cy - s * 0.16)
      g.moveTo(cx - s * 0.28, cy - s * 0.02)
      g.lineTo(cx - s * 0.06, cy - s * 0.02)
      g.stroke()
      break
    }
    case 94: {
      // Video scripting: clapperboard.
      g.strokeRect(cx - s * 0.42, cy - s * 0.16, s * 0.84, s * 0.44)
      g.beginPath()
      g.moveTo(cx - s * 0.46, cy - s * 0.18)
      g.lineTo(cx + s * 0.4, cy - s * 0.42)
      g.lineTo(cx + s * 0.46, cy - s * 0.24)
      g.lineTo(cx - s * 0.4, cy)
      g.closePath()
      g.stroke()
      g.beginPath()
      g.moveTo(cx - s * 0.2, cy - s * 0.3)
      g.lineTo(cx - s * 0.12, cy - s * 0.08)
      g.moveTo(cx + s * 0.04, cy - s * 0.36)
      g.lineTo(cx + s * 0.12, cy - s * 0.14)
      g.stroke()
      break
    }
  }
  g.restore()
}

/** Golf-flag icon for square 1. */
function drawFlag(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.save()
  g.strokeStyle = tokens["navy"]
  g.fillStyle = tokens["red"]
  g.lineWidth = Math.max(2, s * 0.1)
  g.lineCap = "round"
  g.beginPath()
  g.moveTo(cx - s * 0.18, cy + s * 0.42)
  g.lineTo(cx - s * 0.18, cy - s * 0.46)
  g.stroke()
  g.beginPath()
  g.moveTo(cx - s * 0.18, cy - s * 0.44)
  g.lineTo(cx + s * 0.36, cy - s * 0.24)
  g.lineTo(cx - s * 0.18, cy - s * 0.04)
  g.closePath()
  g.fill()
  g.fillStyle = tokens["navy-deep"]
  g.globalAlpha = 0.3
  g.beginPath()
  g.ellipse(cx - s * 0.16, cy + s * 0.44, s * 0.3, s * 0.1, 0, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/** Trophy icon for square 100. */
function drawTrophy(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.save()
  g.strokeStyle = tokens["yellow"]
  g.fillStyle = tokens["yellow"]
  g.lineWidth = Math.max(2, s * 0.11)
  g.lineJoin = "round"
  g.lineCap = "round"

  // Handles.
  g.beginPath()
  g.arc(cx - s * 0.26, cy - s * 0.16, s * 0.16, Math.PI * 0.5, Math.PI * 1.5)
  g.stroke()
  g.beginPath()
  g.arc(cx + s * 0.26, cy - s * 0.16, s * 0.16, -Math.PI * 0.5, Math.PI * 0.5)
  g.stroke()

  // Cup body.
  g.beginPath()
  g.moveTo(cx - s * 0.28, cy - s * 0.34)
  g.lineTo(cx + s * 0.28, cy - s * 0.34)
  g.lineTo(cx + s * 0.2, cy + s * 0.14)
  g.quadraticCurveTo(cx, cy + s * 0.34, cx - s * 0.2, cy + s * 0.14)
  g.closePath()
  g.fill()

  // Stem and base.
  g.beginPath()
  g.moveTo(cx, cy + s * 0.24)
  g.lineTo(cx, cy + s * 0.4)
  g.stroke()
  g.beginPath()
  g.moveTo(cx - s * 0.26, cy + s * 0.44)
  g.lineTo(cx + s * 0.26, cy + s * 0.44)
  g.stroke()
  g.restore()
}

function drawBoard() {
  const cv = document.createElement("canvas")
  cv.width = texW
  cv.height = texH
  const g = cv.getContext("2d")
  if (!g) throw new Error("2D canvas unavailable")

  // Base canvas background: --navy-deep
  g.fillStyle = tokens["navy-deep"]
  g.fillRect(0, 0, texW, texH)

  // 1. Checkerboard alternating --white and --navy
  for (let n = 1; n <= 100; n++) {
    const p = cellToXY(n)
    const x0 = p.x - cellW / 2
    const y0 = p.y - cellH / 2
    const { r, col } = sqRC(n)
    const isWhite = (r + col) % 2 === 0
    g.fillStyle = isWhite ? tokens["white"] : tokens["navy"]
    g.fillRect(x0, y0, cellW, cellH)
  }

  // 2. Start square (1): --green-deep fill
  {
    const p = cellToXY(1)
    g.fillStyle = tokens["green-deep"]
    g.fillRect(p.x - cellW / 2, p.y - cellH / 2, cellW, cellH)
  }

  // 3. End square (100): --red fill
  {
    const p = cellToXY(100)
    g.fillStyle = tokens["red"]
    g.fillRect(p.x - cellW / 2, p.y - cellH / 2, cellW, cellH)
  }

  // 4. Story squares: --yellow base (the raised tile is painted on top later)
  stops.forEach((stop) => {
    if (stop.square === 1 || stop.square === 100) return
    const p = cellToXY(stop.square)
    const x0 = p.x - cellW / 2
    const y0 = p.y - cellH / 2

    g.fillStyle = tokens["yellow"]
    g.fillRect(x0, y0, cellW, cellH)
  })

  // 5. Ladders: two rails plus rungs with a --navy-deep outline, subtle highlight, soft shadow
  const drawLadder = (ladderDef: LadderDef) => {
    const A = cellToXY(ladderDef.start)
    const Z = cellToXY(ladderDef.end)
    const dx = Z.x - A.x
    const dy = Z.y - A.y
    const L = Math.hypot(dx, dy)
    const ux = dx / L
    const uy = dy / L
    const nx = -uy
    const ny = ux
    const off = 32 * U
    const count = Math.max(2, Math.floor(L / (72 * U)))

    let railColor = tokens["yellow"]
    let outlineColor = tokens["navy-deep"]
    let highlightColor = tokens["white"]

    if (ladderDef.slug === "news") {
      railColor = tokens["sky"]
      outlineColor = tokens["navy-deep"]
      highlightColor = tokens["white"]
    } else if (ladderDef.slug === "website") {
      railColor = tokens["purple"]
      outlineColor = tokens["navy-deep"]
      highlightColor = tokens["purple-light"]
    } else if (ladderDef.slug === "social") {
      railColor = tokens["yellow"]
      outlineColor = tokens["yellow-deep"]
      highlightColor = tokens["white"]
    }

    const renderPass = (w: number, col: string, offsetX = 0, offsetY = 0) => {
      g.strokeStyle = col
      g.lineWidth = w
      g.lineCap = "round"

      ;[1, -1].forEach((sd) => {
        g.beginPath()
        g.moveTo(A.x + nx * off * sd + offsetX, A.y + ny * off * sd + offsetY)
        g.lineTo(Z.x + nx * off * sd + offsetX, Z.y + ny * off * sd + offsetY)
        g.stroke()
      })

      for (let k = 1; k <= count; k++) {
        const p = k / (count + 1)
        const px = A.x + dx * p + offsetX
        const py = A.y + dy * p + offsetY
        g.beginPath()
        g.moveTo(px + nx * off, py + ny * off)
        g.lineTo(px - nx * off, py - ny * off)
        g.stroke()
      }
    }

    // Soft shadow
    g.save()
    g.globalAlpha = 0.35
    renderPass(22 * U, tokens["navy-deep"], 6 * U, 8 * U)
    g.restore()

    // Outer outline
    renderPass(22 * U, outlineColor)

    // Rails and rungs fill
    renderPass(14 * U, railColor)

    // Subtle highlight on rails
    g.strokeStyle = highlightColor
    g.lineWidth = 3.5 * U
    g.lineCap = "round"
    ;[1, -1].forEach((sd) => {
      const hOff = (off - 3 * U) * sd
      g.beginPath()
      g.moveTo(A.x + nx * hOff, A.y + ny * hOff)
      g.lineTo(Z.x + nx * hOff, Z.y + ny * hOff)
      g.stroke()
    })
  }
  ladders.forEach(drawLadder)

  // 6. Snakes: thick cartoon bodies with a --navy-deep outline, white dot pattern,
  // big round eyes with pupils, small forked --red tongue, tapering tail.
  const drawSnake = (snakeDef: SnakeDef) => {
    const H = cellToXY(snakeDef.head)
    const T = cellToXY(snakeDef.tail)
    const dx = T.x - H.x
    const dy = T.y - H.y
    const L = Math.hypot(dx, dy)
    const nx = -dy / L
    const ny = dx / L
    const N = 160
    const amp = Math.min(110 * U, L * 0.16)
    const waves = 2.5 + Math.min(1.5, L / (900 * U))
    const pts: Array<{ x: number; y: number; r: number }> = []

    const bodyColor = tokens[snakeDef.colorKey] || tokens["green"]

    for (let i = 0; i <= N; i++) {
      const p = i / N
      const env = Math.min(1, p * 4, (1 - p) * 4)
      const off = Math.sin(p * Math.PI * waves + snakeDef.seed) * amp * env
      pts.push({
        x: H.x + dx * p + nx * off,
        y: H.y + dy * p + ny * off,
        r: (34 - 26 * Math.pow(p, 0.82)) * U,
      })
    }

    // Soft shadow
    g.save()
    g.globalAlpha = 0.35
    g.fillStyle = tokens["navy-deep"]
    pts.forEach((p) => {
      g.beginPath()
      g.arc(p.x + 6 * U, p.y + 7 * U, p.r + 6 * U, 0, Math.PI * 2)
      g.fill()
    })
    g.restore()

    // Outline: --navy-deep
    g.fillStyle = tokens["navy-deep"]
    pts.forEach((p) => {
      g.beginPath()
      g.arc(p.x, p.y, p.r + 6 * U, 0, Math.PI * 2)
      g.fill()
    })

    // Body fill
    g.fillStyle = bodyColor
    pts.forEach((p) => {
      g.beginPath()
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      g.fill()
    })

    // White dot pattern
    g.fillStyle = tokens["white"]
    pts.forEach((p, i) => {
      if (i > 8 && i < N - 6 && i % 6 === 3) {
        g.beginPath()
        g.arc(p.x, p.y, Math.max(2.5 * U, p.r * 0.36), 0, Math.PI * 2)
        g.fill()
      }
    })

    // Cartoon head
    const hx = pts[0]!.x - pts[3]!.x
    const hy = pts[0]!.y - pts[3]!.y
    g.save()
    g.translate(pts[0]!.x, pts[0]!.y)
    g.rotate(Math.atan2(hy, hx))

    // Head outline
    g.fillStyle = tokens["navy-deep"]
    g.beginPath()
    g.ellipse(8 * U, 0, 56 * U, 42 * U, 0, 0, Math.PI * 2)
    g.fill()

    // Head fill
    g.fillStyle = bodyColor
    g.beginPath()
    g.ellipse(8 * U, 0, 50 * U, 36 * U, 0, 0, Math.PI * 2)
    g.fill()

    // Big round eyes
    ;[1, -1].forEach((sd) => {
      g.fillStyle = tokens["white"]
      g.beginPath()
      g.arc(18 * U, 17 * U * sd, 13 * U, 0, Math.PI * 2)
      g.fill()

      g.strokeStyle = tokens["navy-deep"]
      g.lineWidth = 2.5 * U
      g.stroke()

      // Pupils looking forward
      g.fillStyle = tokens["navy-deep"]
      g.beginPath()
      g.arc(22 * U, 17 * U * sd, 6 * U, 0, Math.PI * 2)
      g.fill()

      // Shine
      g.fillStyle = tokens["white"]
      g.beginPath()
      g.arc(24 * U, (17 * sd - 2) * U, 2.5 * U, 0, Math.PI * 2)
      g.fill()
    })

    // Forked --red tongue
    g.strokeStyle = tokens["red"]
    g.lineWidth = 5 * U
    g.lineCap = "round"
    g.beginPath()
    g.moveTo(56 * U, 0)
    g.lineTo(80 * U, 0)
    g.moveTo(80 * U, 0)
    g.lineTo(94 * U, -10 * U)
    g.moveTo(80 * U, 0)
    g.lineTo(94 * U, 10 * U)
    g.stroke()

    g.restore()
  }
  allSnakes.forEach(drawSnake)

  // 7a. Start / finish are raised tiles too, painted above ladders and snakes.
  ;[
    { square: 1, fill: tokens["green-deep"], lip: tokens["green"] },
    { square: 100, fill: tokens["red"], lip: tokens["red-text"] },
  ].forEach(({ square, fill, lip }) => {
    const p = cellToXY(square)
    const scale = 1.18
    const w = cellW * scale
    const h = cellH * scale
    const x = p.x - w / 2
    const y = p.y - h / 2
    const r = 0.14 * cellW

    g.save()
    g.globalAlpha = 0.28
    g.fillStyle = tokens["navy-deep"]
    roundRectPath(g, x + 5 * U, y + 8 * U, w, h, r)
    g.fill()
    g.restore()

    g.fillStyle = fill
    roundRectPath(g, x, y, w, h, r)
    g.fill()

    // Deeper lower lip, like a physical button.
    g.fillStyle = lip
    g.globalAlpha = 0.55
    roundRectPath(g, x + 4 * U, y + h - 18 * U, w - 8 * U, 16 * U, r * 0.5)
    g.fill()
    g.globalAlpha = 1

    // Top gloss.
    g.strokeStyle = tokens["white"]
    g.globalAlpha = 0.45
    g.lineWidth = 2.5 * U
    g.beginPath()
    g.moveTo(x + r, y + 4 * U)
    g.lineTo(x + w - r, y + 4 * U)
    g.stroke()
    g.globalAlpha = 1

    const iconSize = (mobileMode ? 0.4 : 0.34) * cellW
    const iconY = p.y - cellH * 0.06
    if (square === 1) drawFlag(g, p.x, iconY, iconSize)
    else drawTrophy(g, p.x, iconY, iconSize)
  })

  // 7. Raised story tiles on top of ladders and snakes: rounded corners,
  // soft shadow, small icon and a short label (max two lines).
  tileScales.clear()
  stops.forEach((stop) => {
    if (stop.square === 1 || stop.square === 100) return
    const p = cellToXY(stop.square)
    const ctx = g
    const labelText = shortLabelFor(stop.slug) || stop.label
    const labelFont = (sz: number) => `700 ${sz}px ${LABEL_FONT_STACK}`
    const forced = forcedLabelLines(labelText)

    // Slightly smaller text leaves comfortable room around every word.
    const minFont = (mobileMode ? 70 : 60) * U
    let fontSize = (mobileMode ? 76 : 72) * U
    let tileScale = 1.22
    let maxWidth = cellW * tileScale * 0.92
    ctx.font = labelFont(fontSize)
    let lines = forced ?? wrapLabel(ctx, labelText, fontSize, maxWidth)

    while (lines.length > 2 && fontSize > minFont) {
      fontSize -= 2 * U
      ctx.font = labelFont(fontSize)
      lines = wrapLabel(ctx, labelText, fontSize, maxWidth)
    }

    // Grow the tile before shrinking the lettering.
    const tooWide = () => lines.some((line) => ctx.measureText(line).width > maxWidth)
    while (tileScale < 1.36 && tooWide()) {
      tileScale = Math.min(1.36, tileScale + 0.02)
      maxWidth = cellW * tileScale * 0.92
    }
    tileScales.set(stop.square, tileScale)

    while (fontSize > minFont && tooWide()) {
      fontSize -= 2 * U
      ctx.font = labelFont(fontSize)
    }
    // Last resort: keep glyph proportions instead of squashing them.
    while (tooWide() && fontSize > 44 * U) {
      fontSize -= 2 * U
      ctx.font = labelFont(fontSize)
    }

    const tileW = cellW * tileScale
    const tileH = cellH * tileScale
    const tx = p.x - tileW / 2
    const ty = p.y - tileH / 2
    const radius = 0.14 * cellW

    // Soft drop shadow.
    g.save()
    g.globalAlpha = 0.38
    g.fillStyle = tokens["navy-deep"]
    roundRectPath(g, tx + 5 * U, ty + 7 * U, tileW, tileH, radius)
    g.fill()
    g.restore()

    // Raised tile.
    g.fillStyle = tokens["yellow"]
    roundRectPath(g, tx, ty, tileW, tileH, radius)
    g.fill()
    g.strokeStyle = tokens["yellow-deep"]
    g.lineWidth = 4 * U
    roundRectPath(g, tx + 2 * U, ty + 2 * U, tileW - 4 * U, tileH - 4 * U, radius - 2 * U)
    g.stroke()

    // Soft top highlight so the tile reads as a raised button.
    g.strokeStyle = tokens["white"]
    g.globalAlpha = 0.4
    g.lineWidth = 2.4 * U
    g.beginPath()
    g.moveTo(tx + radius, ty + 4 * U)
    g.lineTo(tx + tileW - radius, ty + 4 * U)
    g.stroke()
    g.globalAlpha = 1

    // Icon stays above the label; number is painted later in the tile corner.
    const iconSize = (mobileMode ? 0.27 : 0.22) * cellW
    const iconCy = p.y - cellH * (mobileMode ? 0.22 : 0.23)
    drawCellIcon(g, stop.square, p.x, iconCy, iconSize)

    ctx.font = labelFont(fontSize)
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.lineJoin = "round"

    // Fit the text inside the real tile bounds, below the icon.
    const lineFactor = mobileMode ? 1.04 : 1.1
    const contentTop = Math.max(ty + 10 * U, iconCy + iconSize * 0.55 + 4 * U)
    // Bottom-row tiles extend past the canvas; keep the text above the frame.
    const contentBottom = Math.min(ty + tileH - 14 * U, texH - 36 * U)
    let lineHeight = fontSize * lineFactor
    let totalH = lines.length * lineHeight
    if (totalH > contentBottom - contentTop) {
      fontSize = Math.max(48 * U, (contentBottom - contentTop) / (lines.length * lineFactor))
      ctx.font = labelFont(fontSize)
      lineHeight = fontSize * lineFactor
      totalH = lines.length * lineHeight
    }
    const blockCenter = (contentTop + contentBottom) / 2
    let startY = blockCenter - totalH / 2 + lineHeight / 2
    const minStartY = contentTop + lineHeight / 2
    const maxStartY = contentBottom - lineHeight / 2 - (lines.length - 1) * lineHeight
    startY = Math.min(Math.max(startY, minStartY), Math.max(minStartY, maxStartY))

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight
      // Thin dark outline thickens the glyphs without distorting them.
      g.lineWidth = 2.4 * U
      g.strokeStyle = tokens["navy-deep"]
      g.strokeText(line, p.x, y)
      g.fillStyle = tokens["navy"]
      g.fillText(line, p.x, y)
    })
  })

  // 8. Start square label (number is painted in the final high-contrast pass)
  {
    const p = cellToXY(1)
    g.fillStyle = tokens["white"]
    g.font = `800 ${(mobileMode ? 62 : 44) * U}px Alexandria, Arial, sans-serif`
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText(boardText("board_start_label", "boardStart"), p.x, p.y + cellH * 0.28)
  }

  // 9. End square label and sparkle strokes
  {
    const p = cellToXY(100)

    g.fillStyle = tokens["white"]
    g.font = `800 ${(mobileMode ? 62 : 44) * U}px Alexandria, Arial, sans-serif`
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText(kindText("end"), p.x, p.y + cellH * 0.28)

    // Two small --yellow sparkle strokes flanking the end label.
    const sy = p.y + cellH * 0.2
    g.strokeStyle = tokens["yellow"]
    g.lineWidth = 4 * U
    g.lineCap = "round"
    g.beginPath()
    g.moveTo(p.x - 42 * U, sy + 6 * U)
    g.lineTo(p.x - 52 * U, sy - 4 * U)
    g.moveTo(p.x - 44 * U, sy + 18 * U)
    g.lineTo(p.x - 56 * U, sy + 20 * U)
    g.moveTo(p.x + 42 * U, sy + 6 * U)
    g.lineTo(p.x + 52 * U, sy - 4 * U)
    g.moveTo(p.x + 44 * U, sy + 18 * U)
    g.lineTo(p.x + 56 * U, sy + 20 * U)
    g.stroke()
  }

  // 10. Numbers: painted last so ladders and snakes never hide them. On story
  // tiles the number moves to the tile's own corner (it is slightly larger than
  // the cell) so it never collides with the icon.
  for (let n = 1; n <= 100; n++) {
    const p = cellToXY(n)
    const { r, col } = sqRC(n)
    const x0 = p.x - cellW / 2
    const y0 = p.y - cellH / 2
    const isWhite = (r + col) % 2 === 0
    const onTile = stopsBySquare.has(n) && n !== 1 && n !== 100

    const numberFont = (mobileMode ? 80 : 58) * U
    g.fillStyle = onTile ? tokens["navy"] : n === 1 || n === 100 ? tokens["white"] : isWhite ? tokens["navy"] : tokens["white"]
    g.font = `700 ${numberFont}px Alexandria, Arial, sans-serif`
    g.textAlign = "right"
    g.textBaseline = "top"

    let nx: number
    let ny: number
    if (onTile) {
      const tileScale = tileScales.get(n) ?? 1.16
      nx = p.x + (cellW * tileScale) / 2 - 14 * U
      ny = p.y - (cellH * tileScale) / 2 + (mobileMode ? 4 : 12) * U
      // Tiles on the top row stick out of the texture; keep the number inside
      // the visible area and clear of the yellow frame.
      ny = Math.max(40 * U, ny)
    } else {
      nx = x0 + cellW - 40 * U
      ny = y0 + 40 * U
    }
    g.fillText(String(n), nx, ny)
  }

  // 11. Frame: rounded --yellow border with a pronounced bottom lip.
  const frameRadius = Math.min(110 * U, texW * 0.05)
  g.strokeStyle = tokens["navy-deep"]
  g.lineWidth = 8 * U
  roundRectPath(g, 4 * U, 4 * U, texW - 8 * U, texH - 8 * U, frameRadius)
  g.stroke()

  g.strokeStyle = tokens["yellow"]
  g.lineWidth = 30 * U
  roundRectPath(g, 18 * U, 18 * U, texW - 36 * U, texH - 36 * U, frameRadius - 6 * U)
  g.stroke()

  g.strokeStyle = tokens["yellow-deep"]
  g.lineWidth = 4 * U
  roundRectPath(g, 34 * U, 34 * U, texW - 68 * U, texH - 68 * U, frameRadius - 14 * U)
  g.stroke()

  // Bottom lip: a deeper yellow band so the frame reads as a physical tray.
  g.fillStyle = tokens["yellow"]
  roundRectPath(g, 0, texH - 30 * U, texW, 30 * U, frameRadius - 8 * U)
  g.fill()
  g.fillStyle = tokens["yellow-deep"]
  g.fillRect(0, texH - 8 * U, texW, 8 * U)

  const texture = new THREE.CanvasTexture(cv)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = renderer?.capabilities.getMaxAnisotropy() ?? 1
  texture.needsUpdate = true
  return texture
}

function makeDustSprite() {
  const size = 64
  const cv = document.createElement("canvas")
  cv.width = cv.height = size
  const g = cv.getContext("2d")
  if (!g) return null
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grd.addColorStop(0, "rgba(255,255,255,1)")
  grd.addColorStop(0.45, "rgba(255,255,255,0.5)")
  grd.addColorStop(1, "rgba(255,255,255,0)")
  g.fillStyle = grd
  g.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(cv)
  tex.needsUpdate = true
  return tex
}

function initScene() {
  const canvas = canvasRef.value
  if (!canvas) return

  readTokens()

  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  } catch {
    failed.value = true
    return
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setClearColor(new THREE.Color(tokens["navy-deep"]), 1)

  configureBoard()
  lastViewportW = window.innerWidth
  lastViewportH = window.innerHeight

  scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2(new THREE.Color(tokens["navy-deep"]), 0.008)
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 400)
  camera.position.set(0, 40, 20)

  // Neutral white lights
  scene.add(new THREE.AmbientLight(new THREE.Color(tokens["white"]), 0.9))
  const sun = new THREE.DirectionalLight(new THREE.Color(tokens["white"]), 1.2)
  sun.position.set(10, 30, 15)
  scene.add(sun)

  boardMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(BW, BH),
    new THREE.MeshBasicMaterial({ map: drawBoard(), fog: false }),
  )
  boardMesh.rotation.x = -Math.PI / 2
  scene.add(boardMesh)

  // 3D Frame mesh: recolor to match --yellow
  frameMesh = new THREE.Mesh(
    new THREE.BoxGeometry(BW + 2.2, 0.8, BH + 2.2),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(tokens["yellow"]), roughness: 0.5, fog: false }),
  )
  // Keep the frame clearly below the board plane. At the mobile camera
  // distance a 0.01 gap z-fights and the yellow frame bleeds over the texture.
  frameMesh.position.y = -0.85
  scene.add(frameMesh)

  // Front lip so the frame reads as a physical tray, like the reference.
  lipMesh = new THREE.Mesh(
    new THREE.BoxGeometry(BW + 3.4, 1.2, 1.6),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(tokens["yellow"]), roughness: 0.45, fog: false }),
  )
  lipMesh.position.set(0, -0.55, BH / 2 + 0.55)
  scene.add(lipMesh)

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(tokens["navy-deep"]), roughness: 1 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -1.35
  scene.add(floor)

  // Pawn: --red with a --yellow ring
  token = new THREE.Group()
  const tokMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(tokens["red"]),
    roughness: 0.35,
    metalness: 0.25,
    emissive: new THREE.Color(tokens["red"]),
    emissiveIntensity: 0.2,
    fog: false,
  })
  const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 0.7, 20), tokMat)
  token.add(tb)
  const tt = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), tokMat)
  tt.position.y = 0.72
  token.add(tt)
  const crown = new THREE.Mesh(
    new THREE.TorusGeometry(0.3, 0.07, 8, 20),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(tokens["yellow"]),
      emissive: new THREE.Color(tokens["yellow"]),
      emissiveIntensity: 0.45,
      fog: false,
    }),
  )
  crown.rotation.x = Math.PI / 2
  crown.position.y = 1.2
  token.add(crown)
  token.scale.setScalar(1.8)
  scene.add(token)

  tokenPos = cellToWorld(1).clone()
  tokenTarget = tokenPos.clone()

  // Dust particles: white and --yellow
  const N = 140
  const pGeo = new THREE.BufferGeometry()
  const pPos = new Float32Array(N * 3)
  const pCol = new Float32Array(N * 3)
  const whiteCol = new THREE.Color(tokens["white"])
  const yellowCol = new THREE.Color(tokens["yellow"])

  for (let i = 0; i < N; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 70
    pPos[i * 3 + 1] = 2 + Math.random() * 22
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 70
    const isYellow = Math.random() > 0.5
    const c = isYellow ? yellowCol : whiteCol
    pCol[i * 3] = c.r
    pCol[i * 3 + 1] = c.g
    pCol[i * 3 + 2] = c.b
  }
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3))
  pGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 3))
  dust = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      size: 0.14,
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      // Round soft sprite: without it the motes render as hard little squares
      alphaMap: makeDustSprite(),
      depthWrite: false,
    }),
  )
  scene.add(dust)

  raycaster = new THREE.Raycaster()
  const cam = camFor(props.current)
  camPosT.copy(cam.pos)
  camLookT.copy(cam.look)
  camera.fov = cam.fov ?? 50
  camera.updateProjectionMatrix()
  camera.position.copy(camPosT)
  camLook = camLookT.clone()
  camera.lookAt(camLook)

  applySlide(props.current)
  animate()
}

function hideTooltip() {
  tooltip.show = false
  if (canvasRef.value) canvasRef.value.style.cursor = "default"
  hoverSq = null
}

function pickSquare(event: PointerEvent | MouseEvent) {
  if (!renderer || !camera || !raycaster || !boardMesh) return null
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hit = raycaster.intersectObject(boardMesh, false)[0]
  if (!hit?.uv) return null
  return uvToSq(hit.uv.x, hit.uv.y)
}

function onPointerMove(event: PointerEvent) {
  if (slides.value[currentSlide]?.type !== "board") {
    hideTooltip()
    return
  }
  const square = pickSquare(event)
  const stop = square ? stopsBySquare.get(square) : undefined
  if (!stop) {
    hideTooltip()
    return
  }
  hoverSq = stop.square
  tooltip.show = true
  tooltip.x = event.clientX + 16
  tooltip.y = event.clientY + 16
  tooltip.number = `${boardText("tooltip_prefix", "tooltipPrefix")} ${String(stop.square).padStart(2, "0")} · ${kindText(stop.kind)}`
  tooltip.name = stop.square === 94 ? uiT("tooltipVideo") : labels.value[stop.slug] || stop.title
  if (canvasRef.value) canvasRef.value.style.cursor = "pointer"
}

function onClick(event: MouseEvent) {
  if (slides.value[currentSlide]?.type !== "board") return
  const square = pickSquare(event)
  const stop = square ? stopsBySquare.get(square) : undefined
  if (stop) emit("select", stop.slug)
}

function animate() {
  if (disposed || !renderer || !scene || !camera) return
  raf = requestAnimationFrame(animate)
  t += 0.01

  const onBoard = slides.value[currentSlide]?.type === "board"
  // For the first ~2s on the mobile board every idle motion is damped so the
  // frame stays still while the phone finishes settling its viewport.
  const calm = onBoard && isMobile()
    ? Math.min(1, Math.max(0, (performance.now() - boardEnteredAt) / 2000))
    : 1

  camera.position.lerp(camPosT, 0.045)
  camLook.lerp(camLookT, 0.045)
  camera.lookAt(camLook)

  const dist = tokenPos.distanceTo(tokenTarget)
  tokenPos.lerp(tokenTarget, 0.07)

  if (token) {
    token.position.set(
      tokenPos.x,
      0.55 * 1.8 + Math.min(3, dist * 0.28) + Math.sin(t * 1.6) * 0.08 * calm,
      tokenPos.z,
    )
    token.rotation.y += 0.012 * calm
  }
  if (dust) {
    const positions = dust.geometry.attributes.position as {
      array: Float32Array
      needsUpdate: boolean
    }
    const array = positions.array as Float32Array
    for (let i = 0; i < 140; i++) {
      array[i * 3 + 1] += 0.008 * calm
      if (array[i * 3 + 1]! > 26) array[i * 3 + 1] = 2
    }
    positions.needsUpdate = true
  }

  renderer.render(scene, camera)
  if (!readySent) {
    readySent = true
    sceneReady.value = true
    emit("ready")
  }
}

/**
 * Rebuild the texture and plane when the layout switches between square and
 * portrait cells (e.g. a tablet rotating or a resized desktop window).
 */
function rebuildBoard() {
  if (!boardMesh || !frameMesh || !lipMesh) return

  boardMesh.geometry.dispose()
  boardMesh.geometry = new THREE.PlaneGeometry(BW, BH)
  const previous = boardMesh.material.map
  previous?.dispose()
  boardMesh.material.map = drawBoard()
  boardMesh.material.needsUpdate = true

  frameMesh.geometry.dispose()
  frameMesh.geometry = new THREE.BoxGeometry(BW + 2.2, 0.8, BH + 2.2)
  lipMesh.geometry.dispose()
  lipMesh.geometry = new THREE.BoxGeometry(BW + 3.4, 1.2, 1.6)
  lipMesh.position.set(0, -0.55, BH / 2 + 0.55)

  // Keep the pawn on the square it was heading to when the layout flipped.
  const route = routeForSlide(currentSlide)
  const lastSquare = route[route.length - 1] ?? 1
  tokenTarget.copy(cellToWorld(lastSquare))
  tokenPos.copy(tokenTarget)
}

/**
 * Re-fit the renderer only when the viewport really changed. Mobile browsers
 * resize the viewport every time the URL bar slides in or out, so small
 * height-only changes are ignored and the board never re-fits in a loop.
 */
function applyViewportSize(force = false) {
  if (!renderer || !camera) return
  const w = window.innerWidth
  const h = window.innerHeight
  if (!force && w === lastViewportW && Math.abs(h - lastViewportH) < 140) return
  lastViewportW = w
  lastViewportH = h

  const breakpointChanged = (w < 900) !== mobileMode
  const previousTexW = texW
  const previousTexH = texH
  configureBoard()
  if (breakpointChanged || texW !== previousTexW || texH !== previousTexH) {
    rebuildBoard()
  }

  camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setSize(w, h)

  if (slides.value[currentSlide]?.type === "board") {
    const next = fitBoardCamera()
    camera.fov = next.fov ?? 50
    camera.updateProjectionMatrix()
    camera.position.copy(next.pos)
    camPosT.copy(next.pos)
    camLookT.copy(next.look)
    camLook.copy(next.look)
    camera.lookAt(camLook)
  }
}

function scheduleViewportResize() {
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    resizeTimer = null
    applyViewportSize()
  }, 180)
}

watch(
  () => props.current,
  (index) => {
    applySlide(index)
  },
  { flush: "post" },
)

watch(
  () => props.lang,
  () => {
    buildStops()
    if (boardMesh) {
      const previous = boardMesh.material.map
      previous?.dispose()
      boardMesh.material.map = drawBoard()
      boardMesh.material.needsUpdate = true
    }
    // The card flips side with the language; re-fit to the new free area.
    applyViewportSize(true)
    hideTooltip()
  },
  { flush: "post" },
)

onMounted(async () => {
  try {
    await Promise.all([
      document.fonts.load("800 40px Alexandria"),
      document.fonts.load("700 40px Alexandria"),
      document.fonts.load('700 80px "IBM Plex Sans Condensed"'),
    ])
    await document.fonts.ready
  } catch {
    // Font loading is best-effort
  }
  initScene()
  resizeObserver = new ResizeObserver(scheduleViewportResize)
  resizeObserver.observe(document.documentElement)
  window.visualViewport?.addEventListener("resize", scheduleViewportResize)
})

onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(raf)
  routeTimers.forEach((timer) => clearTimeout(timer))
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeObserver?.disconnect()
  window.visualViewport?.removeEventListener("resize", scheduleViewportResize)
  renderer?.dispose()
})
</script>

<template>
  <canvas
    ref="canvasRef"
    id="three-canvas"
    :class="{ 'is-hidden': failed, 'is-ready': sceneReady }"
    @pointermove="onPointerMove"
    @pointerleave="hideTooltip"
    @click="onClick"
  />
  <div v-if="failed" class="board-fallback" aria-hidden="true" />
  <div
    v-show="tooltip.show"
    class="cell-tooltip show"
    :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
  >
    <span class="ct-num">{{ tooltip.number }}</span>
    <span class="ct-name">{{ tooltip.name }}</span>
  </div>
</template>
