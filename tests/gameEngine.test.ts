import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createDeck } from '../src/engine/deck.ts'
import { applyAction, createInitialGameState } from '../src/engine/gameEngine.ts'
import type { GameState, Position } from '../src/engine/types.ts'
import { patternPositions, rotatePattern, validateFire, validateFirebreaks, validateWater } from '../src/engine/validators.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const pos = (row: Position['row'], col: Position['col']): Position => ({ row, col })
const game = (count = 4) => createInitialGameState(count, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

function cardState(name: string): { state: GameState; id: string } {
  const state = game()
  state.phase = 'main_action'
  const card = createDeck().find((c) => c.name === name)
  assert.ok(card)
  const owner = state.players.find((p) => p.hand.some((c) => c.id === card.id))
  if (owner) owner.hand = owner.hand.filter((c) => c.id !== card.id)
  state.deck = state.deck.filter((c) => c.id !== card.id)
  state.players[0].hand.push(card)
  return { state, id: card.id }
}

describe('inicialización y patrones', () => {
  it('prepara tablero, torres, manos, viento y mazo sin Mutual Aid', () => {
    const state = createInitialGameState(2, { random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] } })
    assert.equal(state.activePlayerId, 'player-2')
    assert.equal(state.board.flat().length, 256)
    assert.equal(state.board.flat().filter((c) => c.state === 'eternal_flame').length, 4)
    assert.equal(state.board.flat().filter((c) => c.towerArea).length, 36)
    assert.equal(state.board.flat().filter((c) => c.towerTarget).length, 4)
    assert.deepEqual(state.players.map((p) => p.hand.length), [5, 5])
    assert.equal(state.deck.length, 43)
    assert.ok(state.deck.findIndex((c) => c.effect.kind === 'firestorm') >= 17)
    assert.ok(![...state.deck, ...state.players.flatMap((p) => p.hand)].some((c) => c.effect.kind === 'mutual_aid'))
    assert.deepEqual(JSON.parse(JSON.stringify(state)), state)
    assert.throws(() => game(1))
  })

  it('rota y espeja, rechaza coordenadas inválidas y respeta conectividad', () => {
    assert.deepEqual(rotatePattern([{ dx: 1, dy: 2 }], 90), [{ dx: -2, dy: 1 }])
    assert.deepEqual(rotatePattern([{ dx: 1, dy: 2 }], 270, true), [{ dx: 2, dy: 1 }])
    const state = game()
    assert.throws(() => patternPositions({ offsets: [{ dx: -1, dy: 0 }], rotations: [0], mirror: false }, pos(0, 0), 0))
    validateFire(state.board, [pos(6, 7), pos(5, 7)])
    assert.throws(() => validateFire(state.board, [pos(6, 7), pos(4, 7)]))
    assert.throws(() => validateFire(state.board, [pos(6, 6)]))
    assert.throws(() => validateFirebreaks(state.board, [pos(3, 3), pos(3, 4)]))
    assert.throws(() => validateFirebreaks(state.board, [pos(0, 0)]))
    state.board[1][1].state = 'fire'
    assert.throws(() => validateWater(state.board, [pos(1, 1)]))
  })
})

describe('acciones de juego', () => {
  it('contiene cuatro cartas de viento por dirección y conserva los IDs de las demás cartas', () => {
    const deck = createDeck()
    for (const direction of ['N', 'S', 'E', 'W']) {
      assert.equal(deck.filter((card) => card.effect.kind === 'wind_shift' && card.effect.direction === direction).length, 4)
    }
    assert.equal(deck.filter((card) => card.category === 'wind').length, 16)
    assert.equal(deck.find((card) => card.name === 'Ember')?.id, '6-1')
    assert.equal(new Set(deck.map((card) => card.id)).size, deck.length)
  })

  it('resuelve las tres opciones de viento de manera excluyente', () => {
    const { state, id } = cardState('Wind Shift E')
    const changed = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'change' } })
    assert.equal(changed.wind, 'E')
    assert.deepEqual(changed.board, state.board)
    const rolled = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'roll' } }, { dice: ['N', 'S'] })
    assert.equal(rolled.wind, 'S')
    assert.deepEqual(rolled.board, state.board)
    const placed = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'place', position: pos(7, 9) } })
    assert.equal(placed.wind, 'N')
    assert.equal(placed.board[7][9].state, 'fire')
    assert.throws(() => applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'place', position: pos(6, 7) } }))
    assert.throws(() => applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'change', position: pos(7, 9) } }))
  })

  it('vuelve a tirar direcciones sin torres activas y permite la carta como Shadow', () => {
    const { state, id } = cardState('Wind Shift S')
    state.players[2].status = 'shadow'
    state.players[3].status = 'shadow'
    const changed = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'change' } }, { dice: ['S', 'E'] })
    assert.equal(changed.wind, 'E')
    const rolled = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'wind', option: 'roll' } }, { dice: ['N', 'S', 'E'] })
    assert.equal(rolled.wind, 'E')

    state.players[0].status = 'shadow'
    state.phase = 'shadow_south'
    state.shadowCards = state.players[0].hand.filter((card) => card.id === id)
    state.players[0].hand = state.players[0].hand.filter((card) => card.id !== id)
    const shadow = applyAction(state, { type: 'shadow_south', cardId: id, move: { kind: 'wind', option: 'place', position: pos(9, 7) } })
    assert.equal(shadow.wind, 'N')
    assert.equal(shadow.board[9][7].state, 'fire')
  })

  it('exige avance en dirección del viento y no muta el estado original', () => {
    const state = game()
    assert.throws(() => applyAction(state, { type: 'wind_advance', position: pos(9, 7) }))
    const next = applyAction(state, { type: 'wind_advance', position: pos(6, 7) })
    assert.equal(state.board[6][7].state, 'empty')
    assert.equal(next.board[6][7].state, 'fire')
    assert.equal(next.phase, 'main_action')
  })

  it('Burning Snag ocupa solo las casillas vacías del cuadrado', () => {
    const { state, id } = cardState('Burning Snag')
    state.board[6][8].state = 'firebreak'
    const next = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'snag', origin: pos(5, 7) } })
    assert.equal(next.board[6][8].state, 'firebreak')
    assert.equal(next.board[5][7].state, 'fire')
    assert.equal(next.board[5][8].state, 'fire')
    assert.equal(next.board[6][7].state, 'fire')
  })

  it('Explosion reemplaza el centro y deja intactos cortafuegos y llamas vecinas', () => {
    const { state, id } = cardState('Explosion')
    state.board[4][4].state = 'fire'
    state.board[4][5].state = 'firebreak'
    state.board[3][4].state = 'fire'
    const next = applyAction(state, { type: 'play_card', cardId: id, move: { kind: 'explosion', center: pos(4, 4) } })
    assert.equal(next.board[4][4].state, 'firebreak')
    assert.equal(next.board[4][5].state, 'firebreak')
    assert.equal(next.board[3][4].state, 'fire')
    assert.equal(next.board[3][3].state, 'fire')
    assert.equal(next.board[5][5].state, 'fire')
  })

  it('Bucket solo apaga en torre propia y permite luego Reckless Abandon', () => {
    const state = game()
    state.board[0][1].state = 'fire'
    const next = applyAction(state, { type: 'bucket', positions: [pos(0, 1)] })
    assert.equal(next.players[0].personalCard, 'reckless_abandon')
    assert.equal(next.board[0][1].state, 'empty')
    assert.throws(() => applyAction(next, { type: 'bucket', positions: [pos(0, 1)] }))
    const cards = createDeck().filter((c) => c.category === 'water').slice(0, 3)
    next.players[0].hand = cards
    const after = applyAction(next, { type: 'reckless_abandon', cardIds: cards.map((c) => c.id), positions: [pos(6, 7), pos(5, 7)] })
    assert.equal(after.players[0].hand.length, 0)
    assert.equal(after.board[5][7].state, 'fire')
    assert.equal(after.phase, 'wind_advance')
  })
})

describe('eventos y eliminaciones', () => {
  it('resuelve Firestorm al robar y roba reemplazo, propagando simultáneamente', () => {
    const state = game()
    state.phase = 'main_action'
    const event = state.deck.find((c) => c.effect.kind === 'firestorm')!
    state.deck = [event, ...state.deck.filter((c) => c.id !== event.id)]
    const next = applyAction(state, { type: 'discard', cardIds: [state.players[0].hand[0].id] }, { dice: ['N'] })
    assert.equal(next.board[6][7].state, 'fire')
    assert.equal(next.board[5][7].state, 'empty')
    assert.equal(next.players[0].hand.length, 5)
    assert.ok(next.discardPile.some((c) => c.id === event.id))
    assert.equal(next.firestormsResolved, 1)
  })

  it('conserva Firestorm al reciclar el descarte', () => {
    const state = game()
    state.phase = 'main_action'
    const event = state.deck.find((c) => c.effect.kind === 'firestorm')!
    state.deck = []
    state.discardPile = [event]
    const next = applyAction(state, { type: 'discard', cardIds: [state.players[0].hand[0].id] }, {
      shuffles: [[0, 1]], dice: ['E'],
    })
    assert.equal(next.wind, 'E')
    assert.equal(next.players[0].hand.length, 5)
    assert.ok(next.discardPile.some((c) => c.id === event.id))
  })

  it('resuelve Firestorm aunque sea la única carta restante y no entra en un bucle de robo', () => {
    const state = game()
    state.phase = 'main_action'
    state.players[0].hand = []
    state.discardPile = [state.deck.find((c) => c.effect.kind === 'firestorm')!]
    state.deck = []
    const next = applyAction(state, { type: 'discard', cardIds: [] }, { shuffles: [[0]], dice: ['E'] })
    assert.equal(next.board[7][9].state, 'fire')
    assert.equal(next.players[0].hand.length, 0)
    assert.equal(next.discardPile[0].effect.kind, 'firestorm')
  })

  it('otorga la mano al atacante y resuelve Firestorm parcial', () => {
    const state = game()
    state.board[0][14].state = 'fire'
    state.wind = 'E'
    const victimCards = state.players[1].hand.map((c) => c.id)
    const next = applyAction(state, { type: 'wind_advance', position: pos(0, 15) }, { dice: ['S', 'N'] })
    assert.equal(next.players[1].status, 'shadow')
    assert.equal(next.players[0].handLimit, 6)
    assert.ok(victimCards.every((id) => next.players[0].hand.some((c) => c.id === id)))
    assert.equal(next.board[1][15].state, 'fire')
    assert.equal(next.wind, 'N')
    assert.equal(next.partialFirestormsResolved, 1)
  })

  it('autodestruirse descarta la mano y repone una carta a cada sobreviviente', () => {
    const state = game()
    state.board[0][1].state = 'fire'
    state.wind = 'W'
    const discarded = state.players[0].hand.map((c) => c.id)
    const next = applyAction(state, { type: 'wind_advance', position: pos(0, 0) }, { dice: ['S', 'E'] })
    assert.equal(next.players[0].status, 'shadow')
    assert.ok(discarded.every((id) => next.discardPile.some((c) => c.id === id)))
    assert.deepEqual(next.players.slice(1).map((p) => p.handLimit), [6, 6, 6])
    assert.deepEqual(next.players.slice(1).map((p) => p.hand.length), [6, 6, 6])
    assert.equal(next.activePlayerId, 'player-2')
  })

  it('una eliminación simultánea premia a todos los sobrevivientes una vez', () => {
    const state = game()
    state.phase = 'main_action'
    state.board[1][0].state = 'fire'
    state.board[1][15].state = 'fire'
    const event = state.deck.find((c) => c.effect.kind === 'firestorm')!
    state.deck = [event, ...state.deck.filter((c) => c.id !== event.id)]
    const next = applyAction(state, { type: 'discard', cardIds: [state.players[0].hand[0].id] }, { dice: ['N', 'E', 'S'] })
    assert.deepEqual(next.players.map((p) => p.status), ['shadow', 'shadow', 'active', 'active'])
    assert.deepEqual(next.players.slice(2).map((p) => p.handLimit), [6, 6])
    assert.equal(next.board[0][0].burnedTower, true)
    assert.equal(next.board[0][15].burnedTower, true)
  })

  it('termina con victoria o empate cuando Firestorm destruye las últimas torres', () => {
    const state = game(2)
    state.board[0][1].state = 'fire'
    state.board[15][14].state = 'fire'
    state.wind = 'E'
    const won = applyAction(state, { type: 'wind_advance', position: pos(15, 15) })
    assert.equal(won.result, 'won')
    assert.equal(won.winnerId, 'player-1')
    const tie = game(4)
    tie.phase = 'main_action'
    tie.board[1][0].state = 'fire'
    tie.board[1][15].state = 'fire'
    tie.players[2].status = 'shadow'
    tie.players[3].status = 'shadow'
    const event = tie.deck.find((c) => c.effect.kind === 'firestorm')!
    tie.deck = [event, ...tie.deck.filter((c) => c.id !== event.id)]
    const result = applyAction(tie, { type: 'discard', cardIds: [tie.players[0].hand[0].id] }, { dice: ['N'] })
    assert.equal(result.result, 'draw')
    assert.equal(result.winnerId, null)
  })
})

describe('Shadow of the Wood', () => {
  function shadowGame() {
    const state = game()
    state.players[0].status = 'shadow'
    state.activePlayerId = state.players[0].id
    state.phase = 'shadow_action'
    return state
  }

  it('norte permite cualquier adyacencia y no permite tirar dos veces', () => {
    const rolled = applyAction(shadowGame(), { type: 'shadow_roll' }, { dice: ['N'] })
    assert.throws(() => applyAction(rolled, { type: 'shadow_roll' }, { dice: ['E'] }))
    const next = applyAction(rolled, { type: 'shadow_north', position: pos(9, 7) })
    assert.equal(next.board[9][7].state, 'fire')
    assert.equal(next.activePlayerId, 'player-2')
  })

  it('este coloca tres gemas según las tiradas sin modificar el viento', () => {
    const rolled = applyAction(shadowGame(), { type: 'shadow_roll' }, { dice: ['E', 'N', 'E', 'S'] })
    const next = applyAction(rolled, { type: 'shadow_east', positions: [pos(6, 7), pos(6, 8), pos(9, 7)] })
    assert.equal(next.wind, 'N')
    assert.equal(next.board[6][8].state, 'fire')
    assert.equal(next.board[9][7].state, 'fire')
  })

  it('este permite resolver las tiradas una a una y consultar el tablero actualizado', () => {
    const rolled = applyAction(shadowGame(), { type: 'shadow_roll' }, { dice: ['E', 'N', 'E', 'S'] })
    const first = applyAction(rolled, { type: 'shadow_east_step', position: pos(6, 7) })
    assert.deepEqual(first.shadowDirections, ['E', 'S'])
    assert.equal(first.activePlayerId, 'player-1')
    const second = applyAction(first, { type: 'shadow_east_step', position: pos(6, 8) })
    const third = applyAction(second, { type: 'shadow_east_step', position: pos(9, 7) })
    assert.equal(third.activePlayerId, 'player-2')
    assert.equal(third.wind, 'N')
    assert.equal(third.board[6][8].state, 'fire')
    assert.equal(rolled.board[6][7].state, 'empty')
  })

  it('oeste cambia el viento y sur permite jugar una de las dos cartas', () => {
    const west = applyAction(shadowGame(), { type: 'shadow_roll' }, { dice: ['W'] })
    assert.equal(applyAction(west, { type: 'shadow_west', wind: 'S' }).wind, 'S')
    const south = shadowGame()
    const ember = createDeck().find((c) => c.name === 'Ember')!
    south.deck = [ember, ...south.deck.filter((c) => c.id !== ember.id)]
    const drawn = applyAction(south, { type: 'shadow_roll' }, { dice: ['S'] })
    assert.equal(drawn.shadowCards.length, 2)
    const next = applyAction(drawn, { type: 'shadow_south', cardId: ember.id, move: { kind: 'pattern', origin: pos(6, 7), rotation: 0 } })
    assert.equal(next.board[6][7].state, 'fire')
    assert.equal(next.shadowCards.length, 0)
  })

  it('al quemar una torre descarta la mano, premia sobrevivientes y recibe turno extra', () => {
    const state = shadowGame()
    state.board[0][14].state = 'fire'
    state.players[0].hand = []
    const victimCards = state.players[1].hand.map((c) => c.id)
    const rolled = applyAction(state, { type: 'shadow_roll' }, { dice: ['N'] })
    const next = applyAction(rolled, { type: 'shadow_north', position: pos(0, 15) }, { dice: ['S', 'E'] })
    assert.equal(next.activePlayerId, 'player-1')
    assert.equal(next.phase, 'shadow_action')
    assert.equal(next.players[1].status, 'shadow')
    assert.ok(victimCards.every((id) => next.discardPile.some((c) => c.id === id)))
    assert.deepEqual(next.players.slice(2).map((p) => p.handLimit), [6, 6])
    assert.deepEqual(next.players.slice(2).map((p) => p.hand.length), [6, 6])
    const extra = applyAction(next, { type: 'shadow_roll' }, { dice: ['W'] })
    assert.equal(applyAction(extra, { type: 'shadow_west', wind: 'N' }).activePlayerId, 'player-2')
  })

  it('sur resuelve Firestorm y roba una carta de reemplazo antes de elegir', () => {
    const state = shadowGame()
    const event = state.deck.find((c) => c.effect.kind === 'firestorm')!
    state.deck = [event, ...state.deck.filter((c) => c.id !== event.id)]
    const next = applyAction(state, { type: 'shadow_roll' }, { dice: ['S', 'E'] })
    assert.equal(next.shadowCards.length, 2)
    assert.ok(next.shadowCards.every((c) => c.effect.kind !== 'firestorm'))
    assert.equal(next.board[7][9].state, 'fire')
  })

  it('sur solo puede pasar si ninguna carta se puede jugar', () => {
    const state = shadowGame()
    state.phase = 'shadow_south'
    state.shadowCards = createDeck().filter((c) => c.name === 'Smokejumper').slice(0, 2)
    const next = applyAction(state, { type: 'shadow_south_skip' })
    assert.equal(next.activePlayerId, 'player-2')
    assert.equal(next.discardPile.length, 2)
    state.board[5][5].state = 'fire'
    assert.throws(() => applyAction(state, { type: 'shadow_south_skip' }))
  })
})
