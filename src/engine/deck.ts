import type { Card, Offset, Pattern } from './types'

const pattern = (
  offsets: Offset[],
  rotations: Pattern['rotations'] = [0, 90, 180, 270],
  mirror = false,
): Pattern => ({ offsets, rotations, mirror })

const line3 = pattern([{ dx: 0, dy: 0 }, { dx: 1, dy: 0 }, { dx: 2, dy: 0 }], [0, 90])

// Copy counts and diagrams not specified in the design are provisional.
const definitions: { count: number; card: Omit<Card, 'id'> }[] = [
  ...(['N', 'S', 'E', 'W'] as const).map((direction) => ({
    count: 3,
    card: {
      name: `Wind Shift ${direction}`,
      category: 'wind' as const,
      effect: { kind: 'wind_shift' as const, direction, fireGems: 1 as const },
    },
  })),
  { count: 4, card: { name: 'Gust / Wind Die', category: 'wind', effect: { kind: 'wind_die' } } },
  { count: 4, card: { name: 'Ember', category: 'fire', effect: {
    kind: 'place_fire', pattern: pattern([{ dx: 0, dy: 0 }], [0]),
  } } },
  { count: 4, card: { name: 'Spark', category: 'fire', effect: {
    kind: 'place_fire', pattern: pattern([{ dx: 0, dy: 0 }, { dx: 1, dy: 0 }], [0, 90]),
  } } },
  { count: 2, card: { name: 'Flare Up', category: 'fire', effect: {
    kind: 'place_fire', pattern: line3,
  } } },
  { count: 2, card: { name: 'Burning Snag', category: 'fire', effect: {
    kind: 'burning_snag',
  } } },
  { count: 2, card: { name: 'Explosion', category: 'fire', effect: {
    kind: 'explosion',
  } } },
  { count: 6, card: { name: 'Smokejumper', category: 'water', effect: {
    kind: 'extinguish', selection: { kind: 'any', min: 1, max: 2 }, excludesTowerAreas: true,
  } } },
  { count: 3, card: { name: 'Fire Engine', category: 'water', effect: {
    kind: 'extinguish', selection: { kind: 'pattern', pattern: line3 }, excludesTowerAreas: true,
  } } },
  { count: 3, card: { name: 'Air Drop', category: 'water', effect: {
    kind: 'extinguish',
    selection: { kind: 'pattern', pattern: pattern([{ dx: 0, dy: 0 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 1, dy: 1 }], [0]) },
    excludesTowerAreas: true,
  } } },
  { count: 4, card: { name: 'Scratch Line', category: 'firebreak', effect: {
    kind: 'place_firebreak', patterns: [pattern([{ dx: 0, dy: 0 }, { dx: 1, dy: 1 }], [0, 90])],
  } } },
  { count: 4, card: { name: 'Dozer Line', category: 'firebreak', effect: {
    kind: 'place_firebreak', patterns: [
      pattern([{ dx: 0, dy: 0 }, { dx: 2, dy: 0 }], [0, 90]),
      pattern([{ dx: 0, dy: 0 }, { dx: 2, dy: 0 }, { dx: 4, dy: 0 }], [0, 90]),
    ],
  } } },
  { count: 2, card: { name: 'Reforest / Deforest', category: 'firebreak', effect: {
    kind: 'reforest_deforest', removeUpTo: 2, place: 1,
  } } },
  { count: 1, card: { name: 'Firestorm', category: 'event', effect: {
    kind: 'firestorm', initialPlacement: 'lower_half', drawReplacement: true,
  } } },
  { count: 1, card: { name: 'Mutual Aid', category: 'event', effect: {
    kind: 'mutual_aid', optional: true, action: 'exchange_or_shared_draw',
  } } },
]

export function createDeck(): Card[] {
  return definitions.flatMap(({ count, card }, definitionIndex) =>
    Array.from({ length: count }, (_, copyIndex) => ({
      ...structuredClone(card),
      id: `${definitionIndex + 1}-${copyIndex + 1}`,
    })),
  )
}
