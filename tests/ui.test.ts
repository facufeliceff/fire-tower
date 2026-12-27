import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createDeck } from '../src/engine/deck.ts'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { actionLog, newGame, previewCard, runAction } from '../src/ui/game.ts'
import { boardChanges } from '../src/ui/boardAnimation.ts'
import { isGame, loadGame, saveGame } from '../src/ui/storage.ts'
import { gameView, isSnapshot } from '../src/ui/protocol.ts'
import { position } from '../src/engine/validators.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('integración con el motor', () => {
  it('detecta colocaciones, retiros y reemplazos de fichas sin incluir casillas intactas', () => {
    const before = game().board
    before[1][1].state = 'fire'
    before[1][2].state = 'firebreak'
    before[1][3].state = 'fire'
    const after = structuredClone(before)
    after[1][1].state = 'empty'
    after[1][2].state = 'empty'
    after[1][3].state = 'firebreak'
    after[1][4].state = 'fire'
    assert.deepEqual(boardChanges(before, after), [
      { position: position(1, 1), before: 'fire', after: 'empty' },
      { position: position(1, 2), before: 'firebreak', after: 'empty' },
      { position: position(1, 3), before: 'fire', after: 'firebreak' },
      { position: position(1, 4), before: 'empty', after: 'fire' },
    ])
    assert.deepEqual(boardChanges(before, before), [])
  })

  it('conserva la definición de la carta de fuego al guardarla tras jugar un patrón rotado', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Spark')!
    state.players[0].hand = [card]
    state.deck = state.deck.filter((entry) => entry.id !== card.id)
    const next = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin: position(6, 6), rotation: 90 },
    }).game
    assert.deepEqual(next.discardPile.find((entry) => entry.id === card.id), card)
    assert.equal(isGame(next), true)
    let value = ''
    const storage = { getItem: () => value, setItem: (_key: string, data: string) => { value = data }, removeItem: () => {} }
    saveGame(storage, { game: next, logs: [] })
    assert.deepEqual(loadGame(storage)?.game, next)
  })

  it('conserva la carta de fuego al reciclar el descarte para una vista online', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Spark')!
    state.players[0].hand = [card]
    state.deck = []
    const next = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin: position(6, 6), rotation: 90 },
    }).game
    assert.deepEqual(next.players[0].hand.find((entry) => entry.id === card.id), card)
    assert.equal(isSnapshot({ game: gameView(next, 'player-1'), logs: [], revision: 1 }, 'player-1'), true)
  })

  it('informa posiciones del fuego y daños en torres', () => {
    const state = game()
    state.board[0][1].state = 'fire'
    state.wind = 'W'
    const action = { type: 'wind_advance' as const, position: position(0, 0) }
    const result = runAction(state, action)
    const entry = actionLog(state, action, result, 1)
    assert.ok(entry.detail?.includes('F1 C1'))
    assert.ok(entry.detail?.includes('Torre de Jugador 1 alcanzada'))
  })

  it('suministra aleatoriedad bajo demanda sin modificar el estado de entrada', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((c) => c.effect.kind === 'wind_shift')!
    state.players[0].hand = [card]
    state.deck = state.deck.filter((c) => c.id !== card.id)
    const result = runAction(state, { type: 'play_card', cardId: card.id, move: { kind: 'wind', option: 'roll' } })
    assert.ok(result.dice.length >= 1)
    assert.equal(result.game.wind, result.dice.at(-1))
    assert.notEqual(result.game.wind, 'N')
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

  it('convierte las torres no usadas en terreno jugable', () => {
    const state = newGame(2)
    assert.equal(state.board.flat().filter((cell) => cell.towerArea).length, 18)
    assert.equal(state.board.flat().filter((cell) => cell.towerTarget).length, 2)
    assert.equal(state.board[0][15].towerArea, null)
    assert.equal(state.board[15][0].towerArea, null)
  })

  it('permite agua sobre objetivos mixtos y conserva las casillas no apagables', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Air Drop')!
    state.players[0].hand = [card]
    state.deck = state.deck.filter((entry) => entry.id !== card.id)
    state.board[6][6].state = 'fire'
    state.board[6][7].state = 'empty'
    state.board[7][6].state = 'firebreak'
    state.board[7][7].state = 'eternal_flame'

    const preview = previewCard(state, card, position(6, 6), 0, 0, false)
    assert.equal(preview.valid, true)
    const result = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin: position(6, 6), rotation: 0 },
    })
    assert.equal(result.game.board[6][6].state, 'empty')
    assert.equal(result.game.board[6][7].state, 'empty')
    assert.equal(result.game.board[7][6].state, 'firebreak')
    assert.equal(result.game.board[7][7].state, 'eternal_flame')
  })

  it('no previsualiza Dozer dentro del área de ninguna torre', () => {
    const state = game()
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    assert.equal(previewCard(state, card, position(0, 0), 0, 0, false).valid, false)
  })

  it('Dozer Line define y aplica exactamente dos cortafuegos', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    assert.equal(card.effect.kind, 'place_firebreak')
    if (card.effect.kind !== 'place_firebreak') throw new Error('Falta Dozer Line')
    assert.deepEqual(card.effect.patterns.map((pattern) => pattern.offsets.length), [2])
    state.players[0].hand = [card]
    const result = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin: position(3, 3), rotation: 0 },
    })
    const added = result.game.board.flat().filter((cell) => cell.state === 'firebreak').length -
      state.board.flat().filter((cell) => cell.state === 'firebreak').length
    assert.equal(added, 2)
  })

  it('respeta las casillas elegidas por una persona al jugar Dozer como Shadow', () => {
    const state = game()
    state.players[0].status = 'shadow'
    state.phase = 'shadow_south'
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    state.shadowCards = [card]
    const result = runAction(state, {
      type: 'shadow_south', cardId: card.id,
      move: { kind: 'pattern', origin: position(10, 10), rotation: 0 },
    })
    assert.equal(result.game.board[10][10].state, 'firebreak')
    assert.equal(result.game.board[10][12].state, 'firebreak')
  })

  it('permite que Explosion deje su cortafuego central dentro de una zona de torre', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Explosion')!
    state.players[0].hand = [card]
    state.board[1][1].state = 'fire'
    const result = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'explosion', center: position(1, 1) },
    })
    assert.equal(result.game.board[1][1].state, 'firebreak')
    assert.equal(result.game.board[1][1].towerArea, 'northwest')
  })

  it('recorta los patrones de fuego que sobresalen del tablero', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Spark')!
    state.players[0].hand = [card]
    state.board[1][15].state = 'fire'
    const origin = position(0, 15)
    const preview = previewCard(state, card, origin, 0, 0, false)
    assert.equal(preview.valid, true)
    assert.deepEqual(preview.points, [origin])
    const result = runAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin, rotation: 0 },
    })
    assert.equal(result.game.board[0][15].state, 'fire')
  })
})
