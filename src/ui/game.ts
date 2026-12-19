import { applyAction, createInitialGameState, RandomInputRequired } from '../engine/gameEngine.ts'
import type { CardMove, GameAction, RandomInputs } from '../engine/gameEngine.ts'
import type { Card, GameState, Pattern, Position, WindDirection } from '../engine/types.ts'
import {
  cellAt, InvalidMoveError, isFire, neighbors, patternPositions, position, validateFire, validateFirebreaks,
  validateWater, windDestinations,
} from '../engine/validators.ts'
import type { Rotation } from '../engine/validators.ts'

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
  return createInitialGameState(count, {
    random: { dice: [randomDirection()], shuffles: [shuffle(52), shuffle(26)] },
  })
}

export function runAction(game: GameState, action: GameAction): { game: GameState; dice: WindDirection[]; shuffles: number } {
  const dice: WindDirection[] = []
  const shuffles: number[][] = []
  const random: RandomInputs = { dice, shuffles }
  for (let attempt = 0; attempt < 512; attempt++) {
    try {
      return { game: applyAction(game, action, random), dice, shuffles: shuffles.length }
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
  if (effect.kind === 'wind_shift') return { kind: 'wind', position: origin }
  return null
}

export function previewCard(game: GameState, card: Card, origin: Position, rotation: Rotation, index: number, mirror: boolean): { points: Position[]; valid: boolean } {
  const effect = card.effect
  let points: Position[] = [origin]
  try {
    const pattern = cardPattern(card, index)
    if (pattern) {
      points = patternPositions(pattern, origin, rotation, mirror)
      if (effect.kind === 'place_fire') validateFire(game.board, points)
      if (effect.kind === 'place_firebreak') validateFirebreaks(game.board, points)
      if (effect.kind === 'extinguish') validateWater(game.board, points)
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

export const directionName: Record<WindDirection, string> = { N: 'Norte', S: 'Sur', E: 'Este', W: 'Oeste' }

export function describeCard(card: Card): string {
  const effect = card.effect
  switch (effect.kind) {
    case 'place_fire': return `Colocá ${effect.pattern.offsets.length} ${effect.pattern.offsets.length === 1 ? 'gema conectada' : 'gemas conectadas'} al fuego.`
    case 'burning_snag': return 'Encendé las casillas vacías de un cuadrado 2 × 2 junto al fuego.'
    case 'explosion': return 'Convertí una gema en cortafuego y encendé sus casillas vecinas vacías.'
    case 'extinguish': return effect.selection.kind === 'any' ? 'Apagá 1 o 2 gemas fuera de las torres.' : 'Apagá el patrón completo fuera de las torres.'
    case 'place_firebreak': return 'Colocá el patrón de cortafuegos sin que se toquen ortogonalmente.'
    case 'reforest_deforest': return 'Colocá 1 cortafuego o quitá hasta 2 del tablero.'
    case 'wind_shift': return `Cambiá el viento al ${directionName[effect.direction]} y avanzá una gema.`
    case 'wind_die': return 'Tirá el dado y cambiá la dirección del viento.'
    case 'firestorm': return 'El fuego se propaga al robar esta carta.'
    case 'mutual_aid': return 'Evento opcional.'
  }
}
