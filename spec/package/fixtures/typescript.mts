import {
  Animator,
  Color,
  type ColorSpace,
  type Dom,
  type Element,
  Matrix,
  PointArray,
  Rect,
  SVG,
  Svg,
  Timeline,
  makeMorphable,
  off,
  on,
  registerMorphableType,
  registerWindow
} from '@svgdotjs/svg.js'

declare module '@svgdotjs/svg.js' {
  interface SVGEventMap {
    'svgjs:test': CustomEvent<{ value: number }>
  }
}

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false
type Expect<T extends true> = T

registerWindow(window, document)

const animationClock: Performance | DateConstructor = Animator.timer()
animationClock.now()

const drawing: Svg = SVG()
const rect: Rect = drawing.rect(12, 34)
rect.move(5, 6).fill('#f06')
rect.css('fontSize', '12px')
rect.css('font-size', null)
rect.css({ strokeWidth: '2px', fill: null })
const fontSize: string = rect.css('fontSize')

type NextSibling = Expect<Equal<ReturnType<Dom['next']>, Element | undefined>>
type PreviousSibling = Expect<
  Equal<ReturnType<Dom['prev']>, Element | undefined>
>
const next = rect.next()
if (next) next.fill('#f06')
rect.prev()?.fill('#f06')
// @ts-expect-error The last element has no next sibling
rect.next().fill('#f06')
// @ts-expect-error The first element has no previous sibling
rect.prev().fill('#f06')

rect.on('dragover', (event) => {
  type DragEventIsInferred = Expect<Equal<typeof event, DragEvent>>
  const inferred: DragEventIsInferred = true
  event.dataTransfer
  void inferred
})
rect.on('click', (event) => {
  type PointerEventIsInferred = Expect<Equal<typeof event, PointerEvent>>
  const inferred: PointerEventIsInferred = true
  event.pointerId
  void inferred
})
rect.on('svgjs:test', (event) => {
  type CustomEventIsInferred = Expect<
    Equal<typeof event, CustomEvent<{ value: number }>>
  >
  const inferred: CustomEventIsInferred = true
  event.detail.value
  void inferred
})
rect.on('click.menu', (event) => {
  type NamespacedEventIsGeneric = Expect<Equal<typeof event, Event>>
  const inferred: NamespacedEventIsGeneric = true
  void inferred
})
rect.on(['click', 'dragover'], (event) => {
  type EventArrayIsGeneric = Expect<Equal<typeof event, Event>>
  const inferred: EventArrayIsGeneric = true
  void inferred
})
rect.off('dragover', (event) => {
  type DragEventIsInferred = Expect<Equal<typeof event, DragEvent>>
  const inferred: DragEventIsInferred = true
  void inferred
})

on(
  rect,
  'dragover',
  (event) => {
    type GlobalDragEventIsInferred = Expect<Equal<typeof event, DragEvent>>
    const inferred: GlobalDragEventIsInferred = true
    void inferred
  },
  undefined,
  true
)
on(window, 'hashchange', (event) => {
  type WindowEventIsInferred = Expect<Equal<typeof event, HashChangeEvent>>
  const inferred: WindowEventIsInferred = true
  void inferred
})
on(new AbortController().signal, 'abort', (event) => {
  type NativeEventTargetFallsBackToEvent = Expect<Equal<typeof event, Event>>
  const inferred: NativeEventTargetFallsBackToEvent = true
  void inferred
})
rect.off('click', 1)
off(rect, 'click', 1, true)

const timeline = new Timeline()
timeline.reverse().terminate()

new PointArray([[0, 0]]).transformO(new Matrix())
drawing.gradient('linear').stop(0, '#000')

const lab = new Color([50, 50, 5, 'lab'] as const)
const components = lab.toArray()
type ColorSpaces = Expect<
  Equal<ColorSpace, 'rgb' | 'xyz' | 'hsl' | 'lab' | 'lch' | 'cmyk'>
>
type ColorComponents = Expect<
  Equal<typeof components, [number, number, number, number, ColorSpace]>
>
new Color(components)
new Color([30, 24, 50])
new Color([50, 50, 5], 'lab')
new Color([0.1, 0.2, 0.3, 0.4], 'cmyk')
lab.fromArray([0.1, 0.2, 0.3, 0.4, 'cmyk'])
// @ts-expect-error A color needs at least three numeric components
new Color([50, 50, 'lab'])
// @ts-expect-error The space name must come last
lab.fromArray([50, 50, 5, 'lab', 'lab'])
// @ts-expect-error A color has at most four numeric components
new Color([1, 2, 3, 4, 5])
// @ts-expect-error Unknown color space in a tuple
new Color([50, 50, 5, 'lba'])
// @ts-expect-error Unknown color space passed separately
new Color([50, 50, 5], 'lba')
// @ts-expect-error The same color spaces apply to four-component tuples
lab.fromArray([0.1, 0.2, 0.3, 0.4, 'cymk'])

class Pair {
  constructor(public value: number[] = [0, 0]) {}

  init(value: number[]) {
    this.value = value
    return this
  }

  toArray() {
    return this.value
  }
}

registerMorphableType(Pair)
makeMorphable()
