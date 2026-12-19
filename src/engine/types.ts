export const BOARD_SIZE = 16

export type BoardIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
  8 | 9 | 10 | 11 | 12 | 13 | 14 | 15

export interface Position {
  row: BoardIndex
  col: BoardIndex
}

// dx changes the column; dy changes the row.
export interface Offset {
  dx: number
  dy: number
}

export type Sixteen<T> = [
  T, T, T, T, T, T, T, T,
  T, T, T, T, T, T, T, T,
]

export type WindDirection = 'N' | 'S' | 'E' | 'W'
export type TowerId = 'northwest' | 'northeast' | 'southwest' | 'southeast'
export type PlayerColor = 'blue' | 'green' | 'red' | 'yellow'
export type CellState = 'empty' | 'fire' | 'firebreak' | 'eternal_flame'

export interface Cell {
  position: Position
  state: CellState
  towerArea: TowerId | null
  towerTarget: TowerId | null
  burnedTower: boolean
}

export type Board = Sixteen<Sixteen<Cell>>

export interface Tower {
  id: TowerId
  color: PlayerColor
  target: Position
  area: { minRow: BoardIndex; maxRow: BoardIndex; minCol: BoardIndex; maxCol: BoardIndex }
}

export const TOWERS: readonly Tower[] = [
  { id: 'northwest', color: 'blue', target: { row: 0, col: 0 }, area: { minRow: 0, maxRow: 2, minCol: 0, maxCol: 2 } },
  { id: 'northeast', color: 'green', target: { row: 0, col: 15 }, area: { minRow: 0, maxRow: 2, minCol: 13, maxCol: 15 } },
  { id: 'southwest', color: 'red', target: { row: 15, col: 0 }, area: { minRow: 13, maxRow: 15, minCol: 0, maxCol: 2 } },
  { id: 'southeast', color: 'yellow', target: { row: 15, col: 15 }, area: { minRow: 13, maxRow: 15, minCol: 13, maxCol: 15 } },
]

export const ETERNAL_FLAME: readonly Position[] = [
  { row: 7, col: 7 }, { row: 7, col: 8 },
  { row: 8, col: 7 }, { row: 8, col: 8 },
]

export interface Pattern {
  offsets: Offset[]
  rotations: (0 | 90 | 180 | 270)[]
  mirror: boolean
}

export type CardEffect =
  | { kind: 'wind_shift'; direction: WindDirection; fireGems: 1 }
  | { kind: 'wind_die' }
  | { kind: 'place_fire'; pattern: Pattern }
  | { kind: 'burning_snag' }
  | { kind: 'explosion' }
  | { kind: 'extinguish'; selection: { kind: 'any'; min: number; max: number } | { kind: 'pattern'; pattern: Pattern }; excludesTowerAreas: true }
  | { kind: 'place_firebreak'; patterns: Pattern[] }
  | { kind: 'reforest_deforest'; removeUpTo: 2; place: 1 }
  | { kind: 'firestorm'; initialPlacement: 'lower_half'; drawReplacement: true }
  | { kind: 'mutual_aid'; optional: true; action: 'exchange_or_shared_draw' }

export type CardCategory = 'wind' | 'fire' | 'water' | 'firebreak' | 'event'

export interface Card {
  id: string
  name: string
  category: CardCategory
  effect: CardEffect
}

export interface Player {
  id: string
  name: string
  towerId: TowerId
  hand: Card[]
  handLimit: number
  personalCard: 'bucket' | 'reckless_abandon'
  status: 'active' | 'shadow'
}

export interface WindDieResult {
  direction: WindDirection
}

export type TurnPhase = 'wind_advance' | 'main_action' | 'shadow_action' | 'shadow_east' | 'shadow_south' | 'finished'

export interface GameState {
  board: Board
  players: Player[]
  activePlayerId: string
  wind: WindDirection
  phase: TurnPhase
  deck: Card[]
  discardPile: Card[]
  winnerId: string | null
  result: 'playing' | 'won' | 'draw'
  shadowCards: Card[]
  shadowDirections: WindDirection[]
  extraShadowTurns: number
  firestormsResolved: number
  partialFirestormsResolved: number
}
