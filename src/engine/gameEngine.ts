import { createDeck } from './deck.ts'
import { bestDefensivePlacement } from './bot.ts'
import { BOARD_SIZE, ETERNAL_FLAME, TOWERS } from './types.ts'
import type { Board, Card, Cell, GameState, Pattern, Player, Position, Sixteen, TowerId, WindDirection } from './types.ts'
import {
  cellAt, InvalidMoveError, isFire, neighbors, patternPositions, position, requireDistinct,
  validateFire, validateFirebreaks, validateWater, validateWindPlacement,
  windDestinations,
} from './validators.ts'
import type { Coordinate, Rotation } from './validators.ts'

export interface RandomInputs {
  dice?: WindDirection[]
  // Each shuffle is a permutation of the indices of the array being shuffled.
  shuffles?: number[][]
}

export class RandomInputRequired extends Error {
  readonly input: 'die' | 'shuffle'
  readonly size: number
  constructor(input: 'die' | 'shuffle', size = 0) {
    super(input === 'die' ? 'Falta una tirada del dado de viento' : `Falta una permutación de ${size} índices`)
    this.input = input
    this.size = size
  }
}

export interface InitialOptions {
  random: RandomInputs
  startingPlayerId?: string
}

export type CardMove =
  | { kind: 'pattern'; origin: Position; rotation: Rotation; mirror?: boolean; patternIndex?: number }
  | { kind: 'positions'; positions: Position[] }
  | { kind: 'wind'; option: 'change' | 'roll' | 'place'; position?: Position }
  | { kind: 'explosion'; center: Position }
  | { kind: 'snag'; origin: Position }
  | { kind: 'reforest'; action: 'remove' | 'place'; positions: Position[] }

export type GameAction =
  | { type: 'wind_advance'; position?: Position }
  | { type: 'play_card'; cardId: string; move: CardMove }
  | { type: 'discard'; cardIds: string[] }
  | { type: 'bucket'; positions: Position[] }
  | { type: 'reckless_abandon'; cardIds: string[]; positions: Position[] }
  | { type: 'shadow_roll' }
  | { type: 'shadow_north'; position?: Position }
  | { type: 'shadow_east'; positions: (Position | null)[] }
  | { type: 'shadow_east_step'; position: Position | null }
  | { type: 'shadow_south'; cardId: string; move: CardMove }
  | { type: 'shadow_south_skip'; defensive?: boolean }
  | { type: 'shadow_west'; remove?: Position; wind?: WindDirection }

class RandomCursor {
  private diceIndex = 0
  private shuffleIndex = 0
  private readonly inputs: RandomInputs
  readonly shadowTurn: boolean

  constructor(inputs: RandomInputs, shadowTurn = false) {
    this.inputs = inputs
    this.shadowTurn = shadowTurn
  }

  roll(): WindDirection {
    const direction = this.inputs.dice?.[this.diceIndex++]
    if (!direction) throw new RandomInputRequired('die')
    if (!['N', 'E', 'S', 'W'].includes(direction)) {
      throw new Error('Falta una tirada válida del dado de viento')
    }
    return direction
  }

  shuffle<T>(items: readonly T[]): T[] {
    const order = this.inputs.shuffles?.[this.shuffleIndex++]
    if (!order) throw new RandomInputRequired('shuffle', items.length)
    if (order.length !== items.length ||
        new Set(order).size !== items.length ||
        order.some((i) => !Number.isInteger(i) || i < 0 || i >= items.length)) {
      throw new Error(`Falta una permutación válida de ${items.length} índices`)
    }
    return order.map((i) => items[i])
  }
}

function createBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, (_, row) =>
    Array.from({ length: BOARD_SIZE }, (_, col): Cell => {
      const tower = TOWERS.find(({ area }) => row >= area.minRow && row <= area.maxRow &&
        col >= area.minCol && col <= area.maxCol)
      return {
        position: position(row, col),
        state: ETERNAL_FLAME.some((p) => p.row === row && p.col === col) ? 'eternal_flame' : 'empty',
        towerArea: tower?.id ?? null,
        towerTarget: tower && tower.target.row === row && tower.target.col === col ? tower.id : null,
        burnedTower: false,
      }
    }) as Sixteen<Cell>,
  ) as Board
}

function player(state: GameState): Player {
  const found = state.players.find((p) => p.id === state.activePlayerId)
  if (!found) throw new Error('Jugador activo inexistente')
  return found
}

function towerPosition(id: TowerId): Position {
  const tower = TOWERS.find((t) => t.id === id)
  if (!tower) throw new Error('Torre inexistente')
  return tower.target
}

const CLOCKWISE: TowerId[] = ['northwest', 'northeast', 'southeast', 'southwest']
const FIRST_TOWER: Record<WindDirection, TowerId> = {
  N: 'northeast', E: 'southeast', S: 'southwest', W: 'northwest',
}

export function createInitialGameState(playerCount: number, options: InitialOptions): GameState {
  if (![2, 3, 4].includes(playerCount)) throw new Error('Se requieren de 2 a 4 jugadores')
  const random = new RandomCursor(options.random)
  const wind = random.roll()
  const towers: TowerId[] = playerCount === 2
    ? ['northwest', 'southeast']
    : playerCount === 3 ? ['northwest', 'northeast', 'southwest'] : TOWERS.map((t) => t.id)
  const players: Player[] = towers.map((towerId, i) => ({
    id: `player-${i + 1}`, name: `Jugador ${i + 1}`, towerId,
    hand: [], handLimit: 5, personalCard: 'bucket', status: 'active',
  }))
  const startingIndex = CLOCKWISE.indexOf(FIRST_TOWER[wind])
  const firstTower = [...CLOCKWISE.slice(startingIndex), ...CLOCKWISE.slice(0, startingIndex)]
    .find((tower) => towers.includes(tower))
  const firstPlayer = options.startingPlayerId !== undefined
    ? players.find((p) => p.id === options.startingPlayerId)
    : players.find((p) => p.towerId === firstTower)
  if (!firstPlayer) throw new Error('Jugador inicial inválido')

  const cards = createDeck().filter((card) => card.effect.kind !== 'mutual_aid')
  const firestorm = cards.find((card) => card.effect.kind === 'firestorm')
  if (!firestorm) throw new Error('El mazo no contiene Firestorm')
  const actions = random.shuffle(cards.filter((card) => card.id !== firestorm.id))
  const middle = Math.ceil(cards.length / 2)
  const deck = [...actions.slice(0, middle), ...random.shuffle([...actions.slice(middle), firestorm])]
  const state: GameState = {
    board: createBoard(), players, activePlayerId: firstPlayer.id, wind,
    phase: 'wind_advance', deck, discardPile: [], winnerId: null, result: 'playing',
    shadowCards: [], shadowDirections: [], extraShadowTurns: 0,
    firestormsResolved: 0, partialFirestormsResolved: 0,
  }
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < players.length; j++) {
      const current = players[(players.indexOf(firstPlayer) + j) % players.length]
      const card = state.deck.shift()
      if (!card || card.effect.kind === 'firestorm') throw new Error('Mazo inicial inválido')
      current.hand.push(card)
    }
  }
  return state
}

function setState(board: Board, point: Coordinate, value: Cell['state']): void {
  const cell = cellAt(board, point)
  if (!cell) throw new Error('Casilla fuera del tablero')
  cell.state = value
}

function placeFire(state: GameState, points: Position[], random: RandomCursor): void {
  for (const point of points) setState(state.board, point, 'fire')
  resolveBurnedTowers(state, random)
}

function propagate(state: GameState, direction: WindDirection, random: RandomCursor): void {
  const destinations = windDestinations(state.board, direction)
  for (const point of destinations) setState(state.board, point, 'fire')
  resolveBurnedTowers(state, random)
}

function pointsTowardActiveTower(state: GameState, direction: WindDirection): boolean {
  return state.players.some((p) => {
    if (p.status !== 'active') return false
    const target = towerPosition(p.towerId)
    return direction === 'N' ? target.row === 0 : direction === 'S' ? target.row === 15 :
      direction === 'W' ? target.col === 0 : target.col === 15
  })
}

function resolveBurnedTowers(state: GameState, random: RandomCursor): void {
  const burned = state.players.filter((p) => p.status === 'active' &&
    state.board[towerPosition(p.towerId).row][towerPosition(p.towerId).col].state === 'fire')
  if (!burned.length) return
  const attacker = player(state)
  const shadowAttack = random.shadowTurn
  for (const eliminated of burned) {
    eliminated.status = 'shadow'
    state.board[towerPosition(eliminated.towerId).row][towerPosition(eliminated.towerId).col].burnedTower = true
  }
  const survivors = state.players.filter((p) => p.status === 'active')
  if (survivors.length <= 1) {
    for (const eliminated of burned) state.discardPile.push(...eliminated.hand.splice(0))
    state.result = survivors.length ? 'won' : 'draw'
    state.winnerId = survivors[0]?.id ?? null
    state.phase = 'finished'
    return
  }
  if (burned.length === 1 && !shadowAttack && attacker.status === 'active' && attacker !== burned[0]) {
    attacker.hand.push(...burned[0].hand.splice(0))
    attacker.handLimit++
  } else {
    for (const eliminated of burned) state.discardPile.push(...eliminated.hand.splice(0))
    for (const survivor of survivors) survivor.handLimit++
    if (shadowAttack || (burned.length === 1 && burned[0] === attacker)) {
      for (let i = 1; i <= state.players.length; i++) {
        const survivor = state.players[(state.players.indexOf(attacker) + i) % state.players.length]
        if (survivor.status === 'active') drawOne(state, survivor.hand, random, survivor)
      }
    }
  }
  if (state.result !== 'playing') return
  if (shadowAttack) state.extraShadowTurns += burned.length
  state.partialFirestormsResolved++
  const blastDirection = random.roll()
  propagate(state, blastDirection, random)
  if (state.result !== 'playing') return
  let newWind: WindDirection
  do {
    newWind = random.roll()
  } while (!pointsTowardActiveTower(state, newWind))
  state.wind = newWind
}

function drawOne(state: GameState, hand: Card[], random: RandomCursor, recipient?: Player): void {
  let eventWithoutPlayableCards = false
  while (state.result === 'playing') {
    if (recipient && recipient.status !== 'active') return
    if (!state.deck.length) {
      if (!state.discardPile.length || eventWithoutPlayableCards) return
      state.deck = random.shuffle(state.discardPile)
      state.discardPile = []
    }
    const card = state.deck.shift()!
    if (card.effect.kind !== 'firestorm') {
      hand.push(card)
      return
    }
    state.discardPile.push(card)
    state.firestormsResolved++
    const direction = random.roll()
    state.wind = direction
    propagate(state, direction, random)
    eventWithoutPlayableCards = [...state.deck, ...state.discardPile].every((c) => c.effect.kind === 'firestorm')
  }
}

function refill(state: GameState, current: Player, random: RandomCursor): void {
  while (state.result === 'playing' && current.status === 'active' && current.hand.length < current.handLimit) {
    const before = current.hand.length
    drawOne(state, current.hand, random, current)
    if (current.hand.length === before) break
  }
}

function nextTurn(state: GameState): void {
  if (state.result !== 'playing') return
  if (player(state).status === 'shadow' && state.extraShadowTurns > 0) {
    state.extraShadowTurns--
    state.phase = 'shadow_action'
    state.shadowCards = []
    state.shadowDirections = []
    return
  }
  const currentIndex = state.players.findIndex((p) => p.id === state.activePlayerId)
  const next = state.players[(currentIndex + 1) % state.players.length]
  state.activePlayerId = next.id
  state.phase = next.status === 'shadow' ? 'shadow_action' : 'wind_advance'
  state.shadowCards = []
  state.shadowDirections = []
  if (state.phase === 'wind_advance' && !windDestinations(state.board, state.wind).length) {
    state.phase = 'main_action'
  }
}

function requiredPositions(move: CardMove): Position[] {
  if (move.kind !== 'positions') throw new Error('La carta requiere una selección de casillas')
  return move.positions
}

function playEffect(state: GameState, card: Card, move: CardMove, random: RandomCursor): void {
  const effect = card.effect
  switch (effect.kind) {
    case 'place_fire': {
      if (move.kind !== 'pattern') throw new Error('La carta requiere un patrón')
      const points = patternPositions(effect.pattern, move.origin, move.rotation, move.mirror)
      validateFire(state.board, points)
      placeFire(state, points, random)
      return
    }
    case 'burning_snag': {
      if (move.kind !== 'snag') throw new Error('Burning Snag requiere un origen')
      const points = [position(move.origin.row, move.origin.col), position(move.origin.row + 1, move.origin.col),
        position(move.origin.row, move.origin.col + 1), position(move.origin.row + 1, move.origin.col + 1)]
        .filter((p) => cellAt(state.board, p)?.state === 'empty' && !cellAt(state.board, p)?.burnedTower)
      if (!points.length || !points.some((p) => neighbors(p).some((n) => isFire(cellAt(state.board, n))))) {
        throw new Error('Burning Snag necesita una casilla vacía adyacente al fuego')
      }
      placeFire(state, points, random)
      return
    }
    case 'explosion': {
      if (move.kind !== 'explosion' || cellAt(state.board, move.center)?.state !== 'fire') {
        throw new Error('Explosion requiere una gema de fuego existente')
      }
      const points: Position[] = []
      for (let row = move.center.row - 1; row <= move.center.row + 1; row++) {
        for (let col = move.center.col - 1; col <= move.center.col + 1; col++) {
          const cell = cellAt(state.board, { row, col })
          if (cell?.state === 'empty' && !cell.burnedTower) points.push(position(row, col))
        }
      }
      setState(state.board, move.center, 'firebreak')
      placeFire(state, points, random)
      return
    }
    case 'place_firebreak': {
      if (move.kind !== 'pattern') throw new Error('La carta requiere un patrón')
      const pattern = effect.patterns[move.patternIndex ?? 0]
      if (!pattern) throw new Error('Patrón inválido')
      const points = patternPositions(pattern, move.origin, move.rotation, move.mirror)
      validateFirebreaks(state.board, points)
      points.forEach((p) => setState(state.board, p, 'firebreak'))
      return
    }
    case 'extinguish': {
      let points: Position[]
      if (effect.selection.kind === 'any') {
        points = requiredPositions(move)
        if (points.length < effect.selection.min || points.length > effect.selection.max) throw new Error('Cantidad de gemas inválida')
      } else {
        if (move.kind !== 'pattern') throw new Error('La carta requiere un patrón')
        points = patternPositions(effect.selection.pattern, move.origin, move.rotation, move.mirror)
      }
      validateWater(state.board, points)
      points.forEach((p) => setState(state.board, p, 'empty'))
      return
    }
    case 'reforest_deforest': {
      if (move.kind !== 'reforest') throw new Error('Elegí colocar o quitar cortafuegos')
      requireDistinct(move.positions)
      if (move.action === 'place') {
        if (move.positions.length !== 1) throw new Error('Debe colocarse un cortafuego')
        validateFirebreaks(state.board, move.positions)
        move.positions.forEach((p) => setState(state.board, p, 'firebreak'))
      } else {
        if (move.positions.length < 1 || move.positions.length > effect.removeUpTo ||
            move.positions.some((p) => cellAt(state.board, p)?.state !== 'firebreak')) throw new Error('Selección de cortafuegos inválida')
        move.positions.forEach((p) => setState(state.board, p, 'empty'))
      }
      return
    }
    case 'wind_shift':
    case 'wind_die': {
      if (move.kind !== 'wind') throw new Error('La carta requiere una acción de viento')
      if (move.option === 'place') {
        if (effect.kind !== 'wind_shift' || !move.position) throw new Error('Debe elegirse una casilla para el viento')
        validateWindPlacement(state.board, move.position, effect.direction)
        placeFire(state, [move.position], random)
      } else if (move.option === 'roll') {
        if (move.position) throw new Error('La tirada no acepta una posición')
        let rolled: WindDirection
        do {
          rolled = random.roll()
        } while (rolled === state.wind || !pointsTowardActiveTower(state, rolled))
        state.wind = rolled
      } else if (move.option === 'change' && effect.kind === 'wind_shift') {
        if (move.position) throw new Error('Cambiar el viento no acepta una posición')
        let direction = effect.direction
        while (!pointsTowardActiveTower(state, direction)) direction = random.roll()
        state.wind = direction
      } else throw new Error('Opción de viento inválida')
      return
    }
    case 'firestorm':
    case 'mutual_aid':
      throw new Error('Este evento no puede jugarse como carta de acción')
  }
}

function removeCards(hand: Card[], ids: string[]): Card[] {
  if (new Set(ids).size !== ids.length) throw new Error('Carta repetida')
  const cards = ids.map((id) => {
    const card = hand.find((entry) => entry.id === id)
    if (!card) throw new Error('La carta no está en la mano')
    return card
  })
  for (const card of cards) hand.splice(hand.indexOf(card), 1)
  return cards
}

function hasPatternMove(board: Board, pattern: Pattern, validate: (board: Board, points: Position[]) => void): boolean {
  for (const cell of board.flat()) {
    for (const rotation of pattern.rotations) {
      for (const mirror of pattern.mirror ? [false, true] : [false]) {
        try {
          validate(board, patternPositions(pattern, cell.position, rotation, mirror))
          return true
        } catch (error) {
          if (!(error instanceof InvalidMoveError)) throw error
        }
      }
    }
  }
  return false
}

function isPlayable(state: GameState, card: Card): boolean {
  const cells = state.board.flat()
  const effect = card.effect
  switch (effect.kind) {
    case 'place_fire': return hasPatternMove(state.board, effect.pattern, validateFire)
    case 'place_firebreak': return effect.patterns.some((p) => hasPatternMove(state.board, p, validateFirebreaks))
    case 'extinguish': return effect.selection.kind === 'pattern'
      ? hasPatternMove(state.board, effect.selection.pattern, validateWater)
      : cells.some((c) => c.state === 'fire' && !c.towerArea)
    case 'burning_snag':
      return cells.some(({ position: origin }) => {
        if (origin.row === 15 || origin.col === 15) return false
        return [origin, position(origin.row + 1, origin.col), position(origin.row, origin.col + 1),
          position(origin.row + 1, origin.col + 1)].some((p) => {
          const cell = cellAt(state.board, p)
          return cell?.state === 'empty' && !cell.burnedTower &&
            neighbors(p).some((n) => isFire(cellAt(state.board, n)))
        })
      })
    case 'explosion': return cells.some((c) => c.state === 'fire')
    case 'reforest_deforest':
      return cells.some((c) => c.state === 'firebreak') || hasPatternMove(state.board, {
        offsets: [{ dx: 0, dy: 0 }], rotations: [0], mirror: false,
      }, validateFirebreaks)
    case 'wind_shift':
    case 'wind_die': return true
    case 'firestorm':
    case 'mutual_aid': return false
  }
}

export function applyAction(original: GameState, action: GameAction, inputs: RandomInputs = {}): GameState {
  const state = structuredClone(original)
  if (state.result !== 'playing') throw new Error('La partida terminó')
  const current = player(state)
  const random = new RandomCursor(inputs, current.status === 'shadow')
  switch (action.type) {
    case 'wind_advance': {
      if (state.phase !== 'wind_advance' || current.status !== 'active') throw new Error('No es la fase de viento')
      const destinations = windDestinations(state.board, state.wind)
      if (destinations.length) {
        if (!action.position) throw new Error('El avance del viento es obligatorio')
        validateWindPlacement(state.board, action.position, state.wind)
        placeFire(state, [action.position], random)
      } else if (action.position) throw new Error('No hay avances de viento legales')
      if (state.result === 'playing') {
        if (player(state).status === 'shadow') nextTurn(state)
        else state.phase = 'main_action'
      }
      break
    }
    case 'play_card': {
      if (state.phase !== 'main_action' || current.status !== 'active') throw new Error('No es la fase de acción')
      const [card] = removeCards(current.hand, [action.cardId])
      playEffect(state, card, action.move, random)
      state.discardPile.push(card)
      refill(state, current, random)
      nextTurn(state)
      break
    }
    case 'discard': {
      if (state.phase !== 'main_action' || current.status !== 'active') throw new Error('No es la fase de acción')
      if (!action.cardIds.length && current.hand.length) throw new Error('Debe descartarse al menos una carta')
      state.discardPile.push(...removeCards(current.hand, action.cardIds))
      refill(state, current, random)
      nextTurn(state)
      break
    }
    case 'bucket': {
      if (!['wind_advance', 'main_action'].includes(state.phase) || current.status !== 'active' ||
          current.personalCard !== 'bucket') throw new Error('Bucket no está disponible')
      const points = action.positions
      requireDistinct(points)
      if (!points.length || points.length > 3 ||
          !(points.every((p) => p.row === points[0].row) || points.every((p) => p.col === points[0].col)) ||
          points.some((p) => cellAt(state.board, p)?.state !== 'fire' || cellAt(state.board, p)?.towerArea !== current.towerId)) {
        throw new Error('Bucket requiere hasta tres gemas alineadas en la torre propia')
      }
      points.forEach((p) => setState(state.board, p, 'empty'))
      current.personalCard = 'reckless_abandon'
      break
    }
    case 'reckless_abandon': {
      if (!['wind_advance', 'main_action'].includes(state.phase) || current.status !== 'active' ||
          current.personalCard !== 'reckless_abandon') throw new Error('Reckless Abandon no está disponible')
      if (action.cardIds.length !== 3 || action.positions.length !== 2) throw new Error('Se requieren tres cartas y dos gemas')
      const cards = removeCards(current.hand, action.cardIds)
      if (cards.some((card) => card.category !== 'water' && card.category !== 'firebreak')) throw new Error('Se requieren cartas de agua o cortafuegos')
      validateFire(state.board, action.positions)
      state.discardPile.push(...cards)
      placeFire(state, action.positions, random)
      if (state.result === 'playing' && player(state).status === 'shadow') nextTurn(state)
      break
    }
    case 'shadow_roll': {
      if (state.phase !== 'shadow_action' || current.status !== 'shadow' || state.shadowDirections.length) throw new Error('No es el turno de Shadow')
      const direction = random.roll()
      if (direction === 'N') state.shadowDirections = ['N']
      if (direction === 'E') {
        state.shadowDirections = [random.roll(), random.roll(), random.roll()]
        state.phase = 'shadow_east'
      }
      if (direction === 'S') {
        drawOne(state, state.shadowCards, random)
        drawOne(state, state.shadowCards, random)
        if (state.result === 'playing') {
          if (state.shadowCards.length) state.phase = 'shadow_south'
          else nextTurn(state)
        }
      }
      if (direction === 'W') state.shadowDirections = ['W']
      break
    }
    case 'shadow_north': {
      if (state.phase !== 'shadow_action' || state.shadowDirections[0] !== 'N') throw new Error('No se tiró norte')
      const possible = state.board.flat().some((c) => c.state === 'empty' && !c.burnedTower &&
        neighbors(c.position).some((n) => isFire(cellAt(state.board, n))))
      if (possible) {
        if (!action.position) throw new Error('Debe colocarse una gema')
        validateFire(state.board, [action.position])
        placeFire(state, [action.position], random)
      } else if (action.position) throw new Error('No hay colocación posible')
      nextTurn(state)
      break
    }
    case 'shadow_east': {
      if (state.phase !== 'shadow_east' || action.positions.length !== 3) throw new Error('Se requieren tres decisiones de colocación')
      for (let i = 0; i < 3 && state.result === 'playing'; i++) {
        const direction = state.shadowDirections[i]
        const point = action.positions[i]
        if (!windDestinations(state.board, direction).length) {
          if (point) throw new Error('No hay colocación posible para esta dirección')
          continue
        }
        if (!point) throw new Error('Debe colocarse una gema para cada tirada')
        validateWindPlacement(state.board, point, direction)
        placeFire(state, [point], random)
      }
      nextTurn(state)
      break
    }
    case 'shadow_east_step': {
      if (state.phase !== 'shadow_east' || !state.shadowDirections.length) throw new Error('No hay tiradas de Shadow pendientes')
      const direction = state.shadowDirections[0]
      if (!windDestinations(state.board, direction).length) {
        if (action.position) throw new Error('No hay colocación posible para esta dirección')
      } else {
        if (!action.position) throw new Error('Debe colocarse una gema para esta tirada')
        validateWindPlacement(state.board, action.position, direction)
        placeFire(state, [action.position], random)
      }
      state.shadowDirections.shift()
      if (!state.shadowDirections.length) nextTurn(state)
      break
    }
    case 'shadow_south': {
      if (state.phase !== 'shadow_south') throw new Error('No hay cartas de Shadow pendientes')
      const card = state.shadowCards.find((entry) => entry.id === action.cardId)
      if (!card) throw new Error('La carta no está disponible')
      playEffect(state, card, action.move, random)
      state.discardPile.push(...state.shadowCards)
      state.shadowCards = []
      nextTurn(state)
      break
    }
    case 'shadow_south_skip': {
      const playable = state.shadowCards.filter((card) => isPlayable(state, card))
      const maySkipDefensive = action.defensive === true && playable.every((card) => {
        if (card.effect.kind === 'place_firebreak' || card.effect.kind === 'explosion') {
          return !bestDefensivePlacement(state, current, card)
        }
        if (card.effect.kind === 'reforest_deforest' && !state.board.flat().some((cell) => cell.state === 'firebreak')) {
          return !bestDefensivePlacement(state, current, card)
        }
        return false
      })
      if (state.phase !== 'shadow_south' || (playable.length > 0 && !maySkipDefensive)) {
        throw new Error('Solo se puede pasar si ninguna carta de Shadow puede jugarse')
      }
      state.discardPile.push(...state.shadowCards)
      state.shadowCards = []
      nextTurn(state)
      break
    }
    case 'shadow_west': {
      if (state.phase !== 'shadow_action' || state.shadowDirections[0] !== 'W') throw new Error('No se tiró oeste')
      if (Boolean(action.remove) === Boolean(action.wind)) throw new Error('Elegí quitar un cortafuego o cambiar el viento')
      if (action.remove) {
        if (cellAt(state.board, action.remove)?.state !== 'firebreak') throw new Error('No hay cortafuego en esa casilla')
        setState(state.board, action.remove, 'empty')
      } else if (action.wind && ['N', 'S', 'E', 'W'].includes(action.wind)) {
        state.wind = action.wind
      } else throw new Error('Dirección inválida')
      nextTurn(state)
      break
    }
  }
  return state
}
