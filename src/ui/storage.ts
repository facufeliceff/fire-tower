import { createDeck } from '../engine/deck.ts'
import type { GameState } from '../engine/types.ts'

export type LogEntry = { id: number; text: string; detail?: string }
export type SavedGame = { game: GameState; logs: LogEntry[]; botPlayerIds?: string[] }
type GameStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const SAVE_KEY = 'fire-tower:game'
const VERSION = 1
const cards = new Map(createDeck().map((card) => [card.id, JSON.stringify(card)]))

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOneOf(value: unknown, options: readonly string[]): value is string {
  return typeof value === 'string' && options.includes(value)
}

const isDirection = (value: unknown) => isOneOf(value, ['N', 'E', 'S', 'W'])
const isTower = (value: unknown) => isOneOf(value, ['northwest', 'northeast', 'southwest', 'southeast'])
const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function isCard(value: unknown): boolean {
  return isObject(value) && typeof value.id === 'string' && cards.get(value.id) === JSON.stringify(value)
}

function isPlayer(value: unknown): boolean {
  return isObject(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && isTower(value.towerId) && Array.isArray(value.hand) &&
    value.hand.every(isCard) && isCount(value.handLimit) && Number(value.handLimit) > 0 &&
    isOneOf(value.personalCard, ['bucket', 'reckless_abandon']) &&
    isOneOf(value.status, ['active', 'shadow'])
}

function isBoard(value: unknown): boolean {
  return Array.isArray(value) && value.length === 16 && value.every((row, rowIndex) =>
    Array.isArray(row) && row.length === 16 && row.every((cell, colIndex) =>
      isObject(cell) && isObject(cell.position) && cell.position.row === rowIndex &&
      cell.position.col === colIndex &&
      isOneOf(cell.state, ['empty', 'fire', 'firebreak', 'eternal_flame']) &&
      (cell.towerArea === null || isTower(cell.towerArea)) &&
      (cell.towerTarget === null || isTower(cell.towerTarget)) &&
      typeof cell.burnedTower === 'boolean',
    ),
  )
}

export function isGame(value: unknown): value is GameState {
  if (!isObject(value) || !isBoard(value.board) || !Array.isArray(value.players) ||
      value.players.length < 2 || value.players.length > 4 || !value.players.every(isPlayer) ||
      typeof value.activePlayerId !== 'string' ||
      !value.players.some((player) => player.id === value.activePlayerId) ||
      !isDirection(value.wind) ||
      !isOneOf(value.phase, ['wind_advance', 'main_action', 'shadow_action', 'shadow_east', 'shadow_south', 'finished']) ||
      !Array.isArray(value.deck) || !value.deck.every(isCard) ||
      !Array.isArray(value.discardPile) || !value.discardPile.every(isCard) ||
      !isOneOf(value.result, ['playing', 'won', 'draw']) ||
      !(value.winnerId === null || (typeof value.winnerId === 'string' &&
        value.players.some((player) => player.id === value.winnerId))) ||
      !Array.isArray(value.shadowCards) || !value.shadowCards.every(isCard) ||
      !Array.isArray(value.shadowDirections) || !value.shadowDirections.every(isDirection) ||
      !isCount(value.extraShadowTurns) || !isCount(value.firestormsResolved) ||
      !isCount(value.partialFirestormsResolved)) return false
  if ((value.result === 'playing') === (value.phase === 'finished')) return false
  if ((value.result === 'won') !== (value.winnerId !== null)) return false
  if (value.phase === 'shadow_east' && (value.shadowDirections.length < 1 || value.shadowDirections.length > 3)) return false
  return true
}

function isSavedGame(value: unknown): value is SavedGame {
  if (!isObject(value) || !isGame(value.game)) return false
  const game = value.game
  return Array.isArray(value.logs) &&
    value.logs.every((entry) => isObject(entry) && typeof entry.id === 'number' &&
      Number.isFinite(entry.id) && typeof entry.text === 'string' &&
      (entry.detail === undefined || typeof entry.detail === 'string')) &&
    (value.botPlayerIds === undefined || (Array.isArray(value.botPlayerIds) &&
      new Set(value.botPlayerIds).size === value.botPlayerIds.length &&
      value.botPlayerIds.every((id) => typeof id === 'string' &&
        game.players.some((player) => player.id === id))))
}

export function loadGame(storage: GameStorage): SavedGame | null {
  const raw = storage.getItem(SAVE_KEY)
  if (raw === null) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new Error('La partida guardada está dañada.', { cause: error })
  }
  if (!isObject(data) || data.version !== VERSION || !isSavedGame(data.saved)) {
    throw new Error('La partida guardada está dañada o corresponde a una versión incompatible.')
  }
  return data.saved
}

export function saveGame(storage: GameStorage, saved: SavedGame): void {
  storage.setItem(SAVE_KEY, JSON.stringify({ version: VERSION, saved }))
}

export function clearGame(storage: GameStorage): void {
  storage.removeItem(SAVE_KEY)
}
