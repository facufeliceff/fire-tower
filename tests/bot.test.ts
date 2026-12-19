import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chooseBotAction } from '../src/engine/bot.ts'
import { createDeck } from '../src/engine/deck.ts'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { windDestinations } from '../src/engine/validators.ts'
import { runAction } from '../src/ui/game.ts'
import type { Position } from '../src/engine/types.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('bot local', () => {
  it('elige entre destinos del viento el más cercano a la torre rival y no muta el estado', () => {
    const state = game()
    state.wind = 'S'
    state.board[12][13].state = 'fire'
    const before = structuredClone(state)
    const choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'wind_advance')
    if (choice.action.type !== 'wind_advance' || !choice.action.position) throw new Error('Falta destino')
    const distance = (p: Position) => 30 - p.row - p.col
    assert.equal(distance(choice.action.position), Math.min(...windDestinations(state.board, 'S').map(distance)))
    assert.deepEqual(state, before)
    assert.doesNotThrow(() => runAction(state, choice.action))
  })

  it('usa Bucket en la torre y prioriza agua cerca de ella', () => {
    const state = game()
    state.board[1][1].state = 'fire'
    state.board[1][2].state = 'fire'
    let choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'bucket')
    state.board = runAction(state, choice.action).game.board
    state.players[0].personalCard = 'reckless_abandon'
    state.phase = 'main_action'
    state.board[2][3].state = 'fire'
    state.players[0].hand = [createDeck().find((card) => card.name === 'Smokejumper')!,
      createDeck().find((card) => card.name === 'Ember')!]
    choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'play_card')
    if (choice.action.type !== 'play_card') throw new Error('Falta carta')
    assert.equal(choice.action.cardId, state.players[0].hand[0].id)
    assert.doesNotThrow(() => runAction(state, choice.action))
  })

  it('descarta cuando no hay cartas jugables y omite el viento bloqueado', () => {
    const state = game()
    state.phase = 'main_action'
    state.players[0].hand = [createDeck().find((card) => card.name === 'Smokejumper')!]
    let choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'discard')
    assert.doesNotThrow(() => runAction(state, choice.action))
    state.phase = 'wind_advance'
    for (const cell of state.board.flat()) if (cell.state === 'empty') cell.state = 'firebreak'
    choice = chooseBotAction(state)
    assert.deepEqual(choice.action, { type: 'wind_advance', position: undefined })
    assert.doesNotThrow(() => runAction(state, choice.action))
  })

  it('resuelve cada tipo de carta posible en Shadow y pasa cuando ninguna es jugable', () => {
    for (const card of createDeck().filter((c, i, all) =>
      all.findIndex((other) => other.name === c.name) === i && c.category !== 'event')) {
      const state = game()
      state.players[0].status = 'shadow'
      state.phase = 'shadow_south'
      state.shadowCards = [card]
      state.board[6][7].state = 'fire'
      state.board[6][8].state = 'fire'
      state.board[6][9].state = 'fire'
      state.board[5][7].state = 'fire'
      state.board[5][8].state = 'fire'
      const choice = chooseBotAction(state)
      assert.equal(choice.action.type, 'shadow_south', card.name)
      assert.doesNotThrow(() => runAction(state, choice.action), card.name)
    }
    const state = game()
    state.players[0].status = 'shadow'
    state.phase = 'shadow_south'
    state.shadowCards = [createDeck().find((c) => c.name === 'Smokejumper')!]
    const choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'shadow_south_skip')
    assert.doesNotThrow(() => runAction(state, choice.action))
  })

  it('resuelve tirada y decisiones Shadow, incluso cuando el viento está bloqueado', () => {
    const state = game()
    state.players[0].status = 'shadow'
    state.phase = 'shadow_action'
    assert.equal(chooseBotAction(state).action.type, 'shadow_roll')
    for (const direction of ['N', 'W'] as const) {
      state.shadowDirections = [direction]
      const choice = chooseBotAction(state)
      assert.equal(choice.action.type, direction === 'N' ? 'shadow_north' : 'shadow_west')
      assert.doesNotThrow(() => runAction(state, choice.action))
    }
    state.phase = 'shadow_east'
    state.shadowDirections = ['E']
    for (const cell of state.board.flat()) if (cell.state === 'empty') cell.state = 'firebreak'
    const choice = chooseBotAction(state)
    assert.deepEqual(choice.action, { type: 'shadow_east_step', position: null })
    assert.doesNotThrow(() => runAction(state, choice.action))
  })
})
