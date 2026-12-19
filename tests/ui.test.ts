import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createDeck } from '../src/engine/deck.ts'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { previewCard, runAction } from '../src/ui/game.ts'
import { position } from '../src/engine/validators.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('integración con el motor', () => {
  it('suministra aleatoriedad bajo demanda sin modificar el estado de entrada', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((c) => c.effect.kind === 'wind_die')!
    state.players[0].hand = [card]
    state.deck = state.deck.filter((c) => c.id !== card.id)
    const result = runAction(state, { type: 'play_card', cardId: card.id, move: { kind: 'wind' } })
    assert.equal(result.dice.length, 1)
    assert.equal(result.game.wind, result.dice[0])
    assert.equal(state.wind, 'N')
    assert.equal(state.players[0].hand[0].id, card.id)
  })

  it('genera la mezcla del descarte al agotarse el mazo', () => {
    const state = game()
    state.phase = 'main_action'
    state.deck = []
    const result = runAction(state, { type: 'discard', cardIds: [state.players[0].hand[0].id] })
    assert.equal(result.shuffles, 1)
    assert.equal(result.game.players[0].hand.length, 5)
  })

  it('la vista previa valida los patrones sin consumir cartas ni mutar el tablero', () => {
    const state = game()
    const card = createDeck().find((c) => c.name === 'Spark')!
    const valid = previewCard(state, card, position(6, 7), 0, 0, false)
    assert.equal(valid.valid, true)
    assert.deepEqual(valid.points, [position(6, 7), position(6, 8)])
    assert.equal(state.board[6][7].state, 'empty')
    assert.equal(previewCard(state, card, position(6, 7), 90, 0, false).valid, false)
  })
})
