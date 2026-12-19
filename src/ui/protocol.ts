import type { GameAction } from '../engine/gameEngine.ts'
import type { GameState, Player } from '../engine/types.ts'
import type { LogEntry, SavedGame } from './storage.ts'
import { isGame } from './storage.ts'
import { directionName, runAction } from './game.ts'

export type OnlinePlayer = Player & { handCount: number }
export type GameView = Omit<GameState, 'players'> & {
  players: OnlinePlayer[]
  deckCount: number
  discardCount: number
}
export type OnlineSnapshot = { game: GameView; logs: LogEntry[]; revision: number }

export function gameView(game: GameState, viewerId: string): GameView {
  return structuredClone({
    board: game.board,
    players: game.players.map((p) => ({
      id: p.id, name: p.name, towerId: p.towerId, handLimit: p.handLimit,
      personalCard: p.personalCard, status: p.status,
      hand: p.id === viewerId ? p.hand : [], handCount: p.hand.length,
    })),
    activePlayerId: game.activePlayerId, wind: game.wind, phase: game.phase,
    deck: [], discardPile: [], deckCount: game.deck.length, discardCount: game.discardPile.length,
    winnerId: game.winnerId, result: game.result,
    shadowCards: game.activePlayerId === viewerId ? game.shadowCards : [],
    shadowDirections: game.shadowDirections, extraShadowTurns: game.extraShadowTurns,
    firestormsResolved: game.firestormsResolved, partialFirestormsResolved: game.partialFirestormsResolved,
  })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPosition(value: unknown): boolean {
  return isObject(value) && Number.isInteger(value.row) && Number.isInteger(value.col) &&
    typeof value.row === 'number' && value.row >= 0 && value.row < 16 &&
    typeof value.col === 'number' && value.col >= 0 && value.col < 16
}

function isPositions(value: unknown, max: number): boolean {
  return Array.isArray(value) && value.length <= max && value.every(isPosition)
}

function isIds(value: unknown, max: number): boolean {
  return Array.isArray(value) && value.length <= max &&
    value.every((id) => typeof id === 'string' && id.length <= 20)
}

function isMove(value: unknown): boolean {
  if (!isObject(value)) return false
  switch (value.kind) {
    case 'pattern': return isPosition(value.origin) && [0, 90, 180, 270].includes(Number(value.rotation)) &&
      typeof value.rotation === 'number' && (value.mirror === undefined || typeof value.mirror === 'boolean') &&
      (value.patternIndex === undefined || value.patternIndex === 0 || value.patternIndex === 1)
    case 'positions': return isPositions(value.positions, 4)
    case 'wind': return value.position === undefined || isPosition(value.position)
    case 'explosion': return isPosition(value.center)
    case 'snag': return isPosition(value.origin)
    case 'reforest': return (value.action === 'remove' || value.action === 'place') && isPositions(value.positions, 2)
    default: return false
  }
}

export function isAction(value: unknown): value is GameAction {
  if (!isObject(value)) return false
  switch (value.type) {
    case 'wind_advance':
    case 'shadow_north': return value.position === undefined || isPosition(value.position)
    case 'play_card':
    case 'shadow_south': return typeof value.cardId === 'string' && value.cardId.length <= 20 && isMove(value.move)
    case 'discard': return isIds(value.cardIds, 53)
    case 'bucket': return isPositions(value.positions, 3)
    case 'reckless_abandon': return isIds(value.cardIds, 3) && isPositions(value.positions, 2)
    case 'shadow_roll':
    case 'shadow_south_skip': return true
    case 'shadow_east': return Array.isArray(value.positions) && value.positions.length === 3 &&
      value.positions.every((p) => p === null || isPosition(p))
    case 'shadow_east_step': return value.position === null || isPosition(value.position)
    case 'shadow_west': return (value.remove === undefined || isPosition(value.remove)) &&
      (value.wind === undefined || ['N', 'S', 'E', 'W'].includes(String(value.wind)))
    default: return false
  }
}

export function isSnapshot(value: unknown, viewerId: string): value is OnlineSnapshot {
  if (!isObject(value) || !isGame(value.game) || !Array.isArray(value.logs) ||
      typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !isObject(value.game) || typeof value.game.deckCount !== 'number' ||
      !Number.isSafeInteger(value.game.deckCount) || value.game.deckCount < 0 ||
      typeof value.game.discardCount !== 'number' || !Number.isSafeInteger(value.game.discardCount) ||
      value.game.discardCount < 0 || value.game.deck.length || value.game.discardPile.length ||
      (value.game.activePlayerId !== viewerId && value.game.shadowCards.length)) return false
  return value.game.players.every((player) => isObject(player) &&
    typeof player.handCount === 'number' && Number.isSafeInteger(player.handCount) &&
    player.handCount >= 0 && (player.id === viewerId
      ? player.handCount === player.hand.length : player.hand.length === 0)) &&
    value.game.players.some((p) => p.id === viewerId) &&
    value.logs.every((log) => isObject(log) && typeof log.id === 'number' && Number.isFinite(log.id) &&
      typeof log.text === 'string' && (log.detail === undefined || typeof log.detail === 'string'))
}

function describeAction(game: GameState, action: GameAction): string {
  switch (action.type) {
    case 'wind_advance': return action.position ? `avanzó el fuego hacia ${directionName[game.wind]}.` : 'omitió el viento bloqueado.'
    case 'play_card':
    case 'shadow_south': {
      const card = (action.type === 'play_card'
        ? game.players.find((p) => p.id === game.activePlayerId)?.hand : game.shadowCards)?.find((c) => c.id === action.cardId)
      return `jugó ${card?.name ?? 'una carta'}.`
    }
    case 'discard': return `descartó ${action.cardIds.length} ${action.cardIds.length === 1 ? 'carta' : 'cartas'} y repuso su mano.`
    case 'bucket': return 'usó Bucket.'
    case 'reckless_abandon': return 'usó Reckless Abandon.'
    case 'shadow_roll': return 'tiró el dado de Shadow.'
    case 'shadow_north': return 'resolvió la tirada norte de Shadow.'
    case 'shadow_east':
    case 'shadow_east_step': return 'resolvió una tirada este de Shadow.'
    case 'shadow_south_skip': return 'descartó las cartas sin jugadas posibles.'
    case 'shadow_west': return 'resolvió la tirada oeste de Shadow.'
  }
}

export class AuthoritativeGame {
  private saved: SavedGame
  private revision = 0

  constructor(game: GameState) {
    this.saved = { game, logs: [{ id: 0, text: 'Comienza una partida online de 2 jugadores.', detail: `Viento inicial: ${directionName[game.wind]}.` }] }
  }

  snapshot(viewerId: string): OnlineSnapshot {
    if (!this.saved.game.players.some((p) => p.id === viewerId)) throw new Error('Jugador inexistente')
    return { game: gameView(this.saved.game, viewerId), logs: structuredClone(this.saved.logs), revision: this.revision }
  }

  apply(playerId: string, revision: number, input: unknown): void {
    const game = this.saved.game
    if (revision !== this.revision) throw new Error('El estado cambió; esperá la sincronización.')
    if (game.activePlayerId !== playerId) throw new Error('No es tu turno.')
    if (!isAction(input)) throw new Error('Acción inválida.')
    const active = game.players.find((p) => p.id === playerId)
    if (!active) throw new Error('Jugador inexistente.')
    const description = describeAction(game, input)
    const result = runAction(game, input)
    const next = result.game
    const details: string[] = []
    if (result.dice.length) details.push(`Dado: ${result.dice.map((d) => directionName[d]).join(', ')}`)
    if (result.shuffles) details.push('Se mezcló el descarte')
    if (game.wind !== next.wind) details.push(`Viento: ${directionName[next.wind]}`)
    const burned = next.players.filter((p, i) => game.players[i].status === 'active' && p.status === 'shadow')
    if (burned.length) details.push(`${burned.map((p) => p.name).join(' y ')} perdió su torre`)
    if (next.firestormsResolved > game.firestormsResolved) details.push(`¡Firestorm! ×${next.firestormsResolved - game.firestormsResolved}`)
    if (next.partialFirestormsResolved > game.partialFirestormsResolved) details.push(`Firestorm parcial ×${next.partialFirestormsResolved - game.partialFirestormsResolved}`)
    this.saved = { game: next, logs: [{ id: this.revision + 1, text: `${active.name}: ${description}`, ...(details.length ? { detail: details.join(' · ') } : {}) }, ...this.saved.logs] }
    this.revision++
  }
}
