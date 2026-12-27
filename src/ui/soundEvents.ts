import { createDeck } from '../engine/deck.ts'
import type { GameState } from '../engine/types.ts'
import type { SoundEffect } from '../utils/soundEffects.ts'
import { boardChanges } from './boardAnimation.ts'
import type { LogEntry } from './storage.ts'

const cardCategories = new Map(createDeck().map((card) => [card.name, card.category]))

export function soundEvents(before: GameState, after: GameState, entry: LogEntry): SoundEffect[] {
  const effects: SoundEffect[] = []
  const cardName = entry.text.match(/: jugó (.+?)(?: como Shadow)?\.$/)?.[1]
  const category = cardName ? cardCategories.get(cardName) : undefined
  if (cardName) effects.push('card')

  const changes = boardChanges(before.board, after.board)
  const firestorm = after.firestormsResolved > before.firestormsResolved ||
    after.partialFirestormsResolved > before.partialFirestormsResolved
  if (firestorm) effects.push('firestorm')
  if (category === 'fire' || (!firestorm && changes.some((change) => change.after === 'fire' && change.before !== 'fire'))) effects.push('fire')
  if (category === 'water' || changes.some((change) => change.before === 'fire' && change.after === 'empty')) effects.push('water')
  if (changes.some((change) => change.after === 'firebreak' && change.before !== 'firebreak')) effects.push('firebreak')
  if (category === 'wind' || before.wind !== after.wind) effects.push('wind')
  if (after.players.some((player) => player.status === 'shadow' &&
    before.players.some((previous) => previous.id === player.id && previous.status === 'active'))) effects.push('towerFall')
  return effects
}
