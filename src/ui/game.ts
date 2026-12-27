import { applyAction, createInitialGameState, RandomInputRequired } from '../engine/gameEngine.ts'
import { bestDefensivePlacement, chooseBotAction } from '../engine/bot.ts'
import type { CardMove, GameAction, RandomInputs } from '../engine/gameEngine.ts'
import type { Board, Card, Cell, GameState, Pattern, Position, WindDirection } from '../engine/types.ts'
import {
  cellAt, InvalidMoveError, isFire, neighbors, patternPositions, position, rotatePattern, validateFire, validateFirebreaks,
  windDestinations,
} from '../engine/validators.ts'
import type { Rotation } from '../engine/validators.ts'
import type { LogEntry } from './storage.ts'

const directions: WindDirection[] = ['N', 'E', 'S', 'W']
const randomDirection = () => directions[Math.floor(Math.random() * directions.length)]

function shuffle(size: number): number[] {
  const result = Array.from({ length: size }, (_, i) => i)
  for (let i = size - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function newGame(count: number): GameState {
  const game = createInitialGameState(count, {
    random: { dice: [randomDirection()], shuffles: [shuffle(52), shuffle(26)] },
  })
  return normalizeInactiveTowers(game)
}

export function normalizeInactiveTowers(game: GameState): GameState {
  const activeTowers = new Set(game.players.map((player) => player.towerId))
  for (const cell of game.board.flat()) {
    if (cell.towerArea && !activeTowers.has(cell.towerArea)) {
      cell.towerArea = null
      cell.towerTarget = null
    }
  }
  normalizeLegacyDozer(game)
  return game
}

function normalizeLegacyDozer(game: GameState): void {
  const cards = [
    ...game.deck, ...game.discardPile, ...game.shadowCards,
    ...game.players.flatMap((entry) => entry.hand),
  ]
  for (const card of cards) {
    if (card.name === 'Dozer Line' && card.effect.kind === 'place_firebreak') {
      card.effect.patterns = card.effect.patterns.filter((pattern) => pattern.offsets.length === 2)
    }
  }
}

export function runAction(game: GameState, action: GameAction): { game: GameState; dice: WindDirection[]; shuffles: number } {
  const adapted = adaptSpecialCardAction(game, action)
  action = adapted.action
  const dice: WindDirection[] = []
  const shuffles: number[][] = []
  const random: RandomInputs = { dice, shuffles }
  for (let attempt = 0; attempt < 512; attempt++) {
    try {
      const next = applyAction(adapted.game, action, random)
      restoreMixedWaterCells(next, adapted.restorations)
      if (adapted.originalCard) {
        const cards = [...next.deck, ...next.discardPile, ...next.shadowCards, ...next.players.flatMap((player) => player.hand)]
        for (const card of cards) {
          if (card.id === adapted.originalCard.id) Object.assign(card, structuredClone(adapted.originalCard))
        }
      }
      return { game: next, dice, shuffles: shuffles.length }
    } catch (error) {
      if (!(error instanceof RandomInputRequired)) throw error
      if (error.input === 'die') dice.push(randomDirection())
      else shuffles.push(shuffle(error.size))
    }
  }
  throw new Error('No se pudo completar la acción: demasiados eventos consecutivos')
}

export function samePosition(a: Position, b: Position): boolean {
  return a.row === b.row && a.col === b.col
}

export function cardPattern(card: Card, index: number): Pattern | undefined {
  const effect = card.effect
  if (effect.kind === 'place_fire') return effect.pattern
  if (effect.kind === 'place_firebreak') return effect.patterns[index]
  if (effect.kind === 'extinguish' && effect.selection.kind === 'pattern') return effect.selection.pattern
  return undefined
}

export function moveAt(card: Card, origin: Position, rotation: Rotation, index: number, mirror: boolean): CardMove | null {
  const effect = card.effect
  if (cardPattern(card, index)) return { kind: 'pattern', origin, rotation, patternIndex: index, mirror }
  if (effect.kind === 'burning_snag') return { kind: 'snag', origin }
  if (effect.kind === 'explosion') return { kind: 'explosion', center: origin }
  if (effect.kind === 'wind_shift') return { kind: 'wind', option: 'place', position: origin }
  return null
}

export function previewCard(game: GameState, card: Card, origin: Position, rotation: Rotation, index: number, mirror: boolean): { points: Position[]; valid: boolean } {
  const effect = card.effect
  let points: Position[] = [origin]
  try {
    const pattern = cardPattern(card, index)
    if (pattern) {
      if (effect.kind === 'place_fire') {
        points = clippedPatternPositions(pattern, origin, rotation, mirror)
        validateFire(game.board, points)
      } else points = patternPositions(pattern, origin, rotation, mirror)
      if (effect.kind === 'place_firebreak') {
        validateFirebreaks(game.board, points)
        validateOutsideTower(game.board, points)
      }
      if (effect.kind === 'extinguish') validateMixedWater(game.board, points)
    } else if (effect.kind === 'wind_shift') {
      if (!windDestinations(game.board, effect.direction).some((p) => samePosition(p, origin))) throw new InvalidMoveError('Posición inválida')
    } else if (effect.kind === 'explosion') {
      if (cellAt(game.board, origin)?.state !== 'fire') throw new InvalidMoveError('Posición inválida')
      points = [origin]
      for (let row = origin.row - 1; row <= origin.row + 1; row++) {
        for (let col = origin.col - 1; col <= origin.col + 1; col++) {
          const cell = cellAt(game.board, { row, col })
          if (cell?.state === 'empty' && !cell.burnedTower) points.push(position(row, col))
        }
      }
    } else if (effect.kind === 'burning_snag') {
      points = [origin, position(origin.row + 1, origin.col), position(origin.row, origin.col + 1), position(origin.row + 1, origin.col + 1)]
        .filter((p) => cellAt(game.board, p)?.state === 'empty' && !cellAt(game.board, p)?.burnedTower)
      if (!points.some((p) => neighbors(p).some((n) => isFire(cellAt(game.board, n))))) throw new InvalidMoveError('Posición inválida')
    } else throw new InvalidMoveError('La carta no tiene patrón')
    return { points, valid: true }
  } catch (error) {
    if (!(error instanceof InvalidMoveError)) throw error
    return { points, valid: false }
  }
}

type WaterRestoration = { position: Position; cell: { state: Cell['state']; towerArea: Cell['towerArea']; towerTarget: Cell['towerTarget']; burnedTower: boolean } }

function validateOutsideTower(board: Board, points: readonly Position[]): void {
  if (points.some((point) => cellAt(board, point)?.towerArea !== null)) {
    throw new InvalidMoveError('Los cortafuegos no pueden colocarse dentro de una torre')
  }
}

function validWaterCell(board: Board, point: Position): boolean {
  const cell = cellAt(board, point)
  return !!cell && cell.state === 'fire' && cell.towerArea === null
}

function validateMixedWater(board: Board, points: readonly Position[]): void {
  if (!points.length) throw new InvalidMoveError('Debe apagarse al menos una gema')
  if (!points.some((point) => validWaterCell(board, point))) {
    throw new InvalidMoveError('El patrón debe incluir al menos una gema apagable')
  }
}

function restoreMixedWaterCells(game: GameState, restorations: WaterRestoration[]): void {
  for (const restoration of restorations) {
    Object.assign(game.board[restoration.position.row][restoration.position.col], restoration.cell)
  }
}

function clippedPatternPositions(pattern: Pattern, origin: Position, rotation: Rotation, mirror = false): Position[] {
  if (!pattern.rotations.includes(rotation) || (mirror && !pattern.mirror)) throw new InvalidMoveError('Transformación no permitida para esta carta')
  return rotatePattern(pattern.offsets, rotation, mirror)
    .map(({ dx, dy }) => ({ row: origin.row + dy, col: origin.col + dx }))
    .filter((point) => point.row >= 0 && point.row < 16 && point.col >= 0 && point.col < 16)
    .map((point) => position(point.row, point.col))
}

function adaptSpecialCardAction(original: GameState, action: GameAction): { game: GameState; action: GameAction; restorations: WaterRestoration[]; originalCard?: Card } {
  if (action.type !== 'play_card' && action.type !== 'shadow_south') return { game: original, action, restorations: [] }
  const cards = action.type === 'play_card'
    ? original.players.find((entry) => entry.id === original.activePlayerId)?.hand ?? []
    : original.shadowCards
  const card = cards.find((entry) => entry.id === action.cardId)
  if (!card) return { game: original, action, restorations: [] }

  if (card.effect.kind === 'place_firebreak' && action.move.kind === 'pattern') {
    const pattern = card.effect.patterns[action.move.patternIndex ?? 0]
    if (!pattern) throw new InvalidMoveError('Patrón inválido')
    if (card.name === 'Dozer Line' && pattern.offsets.length !== 2) {
      throw new InvalidMoveError('Dozer Line debe colocar exactamente 2 cortafuegos')
    }
    validateOutsideTower(original.board, patternPositions(pattern, action.move.origin, action.move.rotation, action.move.mirror))
  } else if (card.effect.kind === 'reforest_deforest' && action.move.kind === 'reforest' && action.move.action === 'place') {
    validateOutsideTower(original.board, action.move.positions)
  }

  if (card.effect.kind === 'place_fire' && action.move.kind === 'pattern') {
    const fireMove = action.move
    const points = clippedPatternPositions(card.effect.pattern, fireMove.origin, fireMove.rotation, fireMove.mirror)
    validateFire(original.board, points)
    const transformed = rotatePattern(card.effect.pattern.offsets, fireMove.rotation, fireMove.mirror)
      .filter(({ dx, dy }) => {
        const row = fireMove.origin.row + dy
        const col = fireMove.origin.col + dx
        return row >= 0 && row < 16 && col >= 0 && col < 16
      })
    const game = structuredClone(original)
    const clonedHand = action.type === 'play_card'
      ? game.players.find((entry) => entry.id === game.activePlayerId)?.hand ?? []
      : game.shadowCards
    const clonedCard = clonedHand.find((entry) => entry.id === card.id)
    if (!clonedCard || clonedCard.effect.kind !== 'place_fire') throw new InvalidMoveError('Carta de fuego inválida')
    clonedCard.effect.pattern = { offsets: transformed, rotations: [0], mirror: false }
    return {
      game,
      action: { ...action, move: { ...action.move, rotation: 0, mirror: false } },
      restorations: [],
      originalCard: card,
    }
  }

  if (card.effect.kind !== 'extinguish' || card.effect.selection.kind !== 'pattern' || action.move.kind !== 'pattern') {
    return { game: original, action, restorations: [] }
  }
  const points = patternPositions(card.effect.selection.pattern, action.move.origin, action.move.rotation, action.move.mirror)
  validateMixedWater(original.board, points)
  const game = structuredClone(original)
  const restorations: WaterRestoration[] = []
  for (const point of points) {
    if (validWaterCell(original.board, point)) continue
    const source = original.board[point.row][point.col]
    restorations.push({ position: point, cell: {
      state: source.state, towerArea: source.towerArea, towerTarget: source.towerTarget, burnedTower: source.burnedTower,
    } })
    Object.assign(game.board[point.row][point.col], { state: 'fire', towerArea: null })
  }
  return { game, action, restorations }
}

export function legalizeBotAction(game: GameState, action: GameAction): GameAction {
  if (action.type !== 'play_card' && action.type !== 'shadow_south') return action
  const player = game.players.find((entry) => entry.id === game.activePlayerId)
  if (!player) throw new Error('Jugador activo inexistente')
  const hand = action.type === 'play_card' ? player.hand : game.shadowCards
  const card = hand.find((entry) => entry.id === action.cardId)
  if (!card) return action

  if ((card.effect.kind === 'place_firebreak' && action.move.kind === 'pattern') ||
      (card.effect.kind === 'explosion' && action.move.kind === 'explosion') ||
      (card.effect.kind === 'reforest_deforest' && action.move.kind === 'reforest' && action.move.action === 'place')) {
    const move = bestDefensivePlacement(game, player, card)
    if (move) return { ...action, move }
    if (action.type === 'play_card') return { type: 'discard', cardIds: [card.id] }
    return chooseBotAction({ ...game, shadowCards: game.shadowCards.filter((entry) => entry.id !== card.id) }).action
  }
  return action
}

export const directionName: Record<WindDirection, string> = { N: 'Norte', S: 'Sur', E: 'Este', W: 'Oeste' }

export function actionLog(
  before: GameState, action: GameAction,
  result: { game: GameState; dice: WindDirection[]; shuffles: number },
  id: number, actorLabel?: string,
): LogEntry {
  const actor = before.players.find((player) => player.id === before.activePlayerId)
  if (!actor) throw new Error('Jugador activo inexistente')
  const cards = action.type === 'shadow_south' ? before.shadowCards : actor.hand
  const played = action.type === 'play_card' || action.type === 'shadow_south'
    ? cards.find((entry) => entry.id === action.cardId) : undefined
  const discardedIds = action.type === 'discard' || action.type === 'reckless_abandon' ? action.cardIds : []
  const discarded = discardedIds.map((id) => actor.hand.find((entry) => entry.id === id)?.name ?? id)
  const descriptions: Record<GameAction['type'], string> = {
    wind_advance: action.type === 'wind_advance' && !action.position
      ? 'omitió el avance bloqueado' : `avanzó el fuego hacia ${directionName[before.wind]}`,
    play_card: `jugó ${played?.name ?? 'una carta'}`,
    discard: discarded.length ? `descartó ${discarded.join(', ')}` : 'repuso su mano',
    bucket: 'usó Bucket',
    reckless_abandon: `usó Reckless Abandon y descartó ${discarded.join(', ')}`,
    shadow_roll: 'tiró el dado de Shadow',
    shadow_north: 'resolvió la tirada norte de Shadow',
    shadow_east: 'resolvió las tiradas este de Shadow',
    shadow_east_step: 'resolvió una tirada este de Shadow',
    shadow_south: `jugó ${played?.name ?? 'una carta'} como Shadow`,
    shadow_south_skip: `descartó las cartas de Shadow: ${before.shadowCards.map((card) => card.name).join(', ')}`,
    shadow_west: 'resolvió la tirada oeste de Shadow',
  }
  const details: string[] = []
  const locations = (points: readonly Position[]) => points.map((point) => `F${point.row + 1} C${point.col + 1}`).join(', ')
  if ((action.type === 'play_card' || action.type === 'shadow_south') && action.move.kind === 'pattern') {
    details.push(`Origen: ${locations([action.move.origin])} · Rotación: ${action.move.rotation}°${action.move.mirror ? ' · Espejada' : ''}`)
  }
  if ((action.type === 'play_card' || action.type === 'shadow_south') && action.move.kind === 'wind') {
    details.push(action.move.option === 'change' ? 'Opción: cambiar viento' :
      action.move.option === 'roll' ? 'Opción: tirar el dado' : 'Opción: avanzar una gema sin cambiar viento')
  }
  const addedFire: Position[] = []
  const removedFire: Position[] = []
  const addedBreaks: Position[] = []
  const removedBreaks: Position[] = []
  for (const cell of before.board.flat()) {
    const next = result.game.board[cell.position.row][cell.position.col]
    if (cell.state !== 'fire' && next.state === 'fire') addedFire.push(cell.position)
    if (cell.state === 'fire' && next.state !== 'fire') removedFire.push(cell.position)
    if (cell.state !== 'firebreak' && next.state === 'firebreak') addedBreaks.push(cell.position)
    if (cell.state === 'firebreak' && next.state !== 'firebreak') removedBreaks.push(cell.position)
  }
  if (addedFire.length) details.push(`Fuego: ${locations(addedFire)}`)
  if (removedFire.length) details.push(`Fuego retirado: ${locations(removedFire)}`)
  if (addedBreaks.length) details.push(`Cortafuegos: ${locations(addedBreaks)}`)
  if (removedBreaks.length) details.push(`Cortafuegos retirados: ${locations(removedBreaks)}`)
  if (result.dice.length) details.push(`Dado: ${result.dice.map((die) => directionName[die]).join(', ')}`)
  if (before.wind !== result.game.wind) details.push(`Viento: ${directionName[before.wind]} → ${directionName[result.game.wind]}`)
  if (result.shuffles) details.push('Se mezcló el descarte')
  for (const player of result.game.players) {
    const previous = before.players.find((entry) => entry.id === player.id)
    if (!previous) continue
    const removed = player.id === actor.id
      ? [...discardedIds, ...(played && action.type === 'play_card' ? [played.id] : [])] : []
    const existing = new Set(previous.hand.filter((card) => !removed.includes(card.id)).map((card) => card.id))
    const acquired = player.hand.filter((card) => !existing.has(card.id))
    if (acquired.length) details.push(`${player.name} incorporó a su mano: ${acquired.map((card) => card.name).join(', ')}`)
    const damage = addedFire.filter((point) => result.game.board[point.row][point.col].towerArea === player.towerId)
    if (damage.length) details.push(`Torre de ${player.name} alcanzada: ${locations(damage)}`)
    if (previous.status === 'active' && player.status === 'shadow') details.push(`${player.name} perdió su torre`)
  }
  if (result.game.firestormsResolved > before.firestormsResolved) details.push(`Firestorm ×${result.game.firestormsResolved - before.firestormsResolved}`)
  if (result.game.partialFirestormsResolved > before.partialFirestormsResolved) details.push(`Firestorm parcial ×${result.game.partialFirestormsResolved - before.partialFirestormsResolved}`)
  return { id, text: `${actorLabel ?? actor.name}: ${descriptions[action.type]}.`, ...(details.length ? { detail: details.join(' · ') } : {}) }
}

export function describeCard(card: Card): string {
  const effect = card.effect
  switch (effect.kind) {
    case 'place_fire': return `Colocá ${effect.pattern.offsets.length} ${effect.pattern.offsets.length === 1 ? 'gema conectada' : 'gemas conectadas'} al fuego.`
    case 'burning_snag': return 'Encendé las casillas vacías de un cuadrado 2 × 2 junto al fuego.'
    case 'explosion': return 'Convertí una gema en cortafuego y encendé sus casillas vecinas vacías.'
    case 'extinguish': return effect.selection.kind === 'any' ? 'Apagá 1 o 2 gemas fuera de las torres.' : 'Apagá el fuego válido del patrón; el resto queda intacto.'
    case 'place_firebreak': return 'Colocá el patrón de cortafuegos sin que se toquen ortogonalmente.'
    case 'reforest_deforest': return 'Colocá 1 cortafuego o quitá hasta 2 del tablero.'
    case 'wind_shift': return `Elegí: cambiar el viento al ${directionName[effect.direction]}, tirar el dado o avanzar una gema hacia el ${directionName[effect.direction]} sin cambiar el viento.`
    case 'wind_die': return 'Tirá el dado y cambiá la dirección del viento.'
    case 'firestorm': return 'El fuego se propaga al robar esta carta.'
    case 'mutual_aid': return 'Evento opcional.'
  }
}
