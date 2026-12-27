import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chooseBotAction, defensiveFirebreakScore } from '../src/engine/bot.ts'
import { createDeck } from '../src/engine/deck.ts'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { patternPositions, position, validateFirebreaks, windDestinations } from '../src/engine/validators.ts'
import { legalizeBotAction, runAction } from '../src/ui/game.ts'
import type { Position } from '../src/engine/types.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

function defensiveCorridor() {
  const state = game()
  state.activePlayerId = 'player-2'
  state.phase = 'main_action'
  for (const cell of state.board.flat()) cell.state = 'firebreak'
  for (let row = 3; row <= 5; row++) {
    for (let col = 3; col <= 7; col++) state.board[row][col].state = 'empty'
  }
  for (let col = 8; col <= 15; col++) state.board[15][col].state = 'empty'
  for (let row = 8; row <= 15; row++) state.board[row][8].state = 'empty'
  state.board[14][12].state = 'empty'
  state.board[14][10].state = 'empty'
  state.board[8][8].state = 'fire'
  return state
}

describe('bot local', () => {
  it('rechaza cada ficha a cuatro casillas o más cerca de cualquier torre rival, incluso Shadow', () => {
    const state = createInitialGameState(3, {
      random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
      startingPlayerId: 'player-1',
    })
    for (const cell of state.board.flat()) {
      if (cell.state === 'eternal_flame') cell.state = 'empty'
    }
    state.players[1].status = 'shadow'
    state.board[0][15].burnedTower = true
    state.board[0][14].state = 'fire'
    const bot = state.players[0]
    assert.equal(defensiveFirebreakScore(state, bot, [position(0, 11)]), Number.NEGATIVE_INFINITY)
    assert.equal(defensiveFirebreakScore(state, bot, [position(0, 10)]), Number.NEGATIVE_INFINITY)
    assert.equal(defensiveFirebreakScore(state, bot, [position(0, 7), position(0, 11)]), Number.NEGATIVE_INFINITY)
    assert.ok(defensiveFirebreakScore(state, bot, [position(0, 7)]) > 0)
  })

  it('conserva y ejecuta la mejor ubicación defensiva de Dozer, no la primera casilla', () => {
    const state = defensiveCorridor()
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    state.players[1].hand = [card]
    assert.doesNotThrow(() => validateFirebreaks(state.board, [position(4, 4), position(4, 6)]))
    const choice = chooseBotAction(state).action
    assert.equal(choice.type, 'play_card')
    if (choice.type !== 'play_card' || choice.move.kind !== 'pattern') throw new Error('Falta Dozer')
    assert.deepEqual(choice.move.origin, { row: 15, col: 10 })
    const legalized = legalizeBotAction(state, choice)
    assert.deepEqual(legalized, choice)
    const result = runAction(state, legalized)
    assert.equal(result.game.board[15][10].state, 'firebreak')
    assert.equal(result.game.board[15][12].state, 'firebreak')
    assert.equal(result.game.board[4][4].state, 'empty')
  })

  it('busca la mejor ubicación legal para propuestas inválidas de Dozer y Reforest', () => {
    const state = defensiveCorridor()
    const dozer = createDeck().find((entry) => entry.name === 'Dozer Line')!
    const reforest = createDeck().find((entry) => entry.name === 'Reforest / Deforest')!
    state.players[1].hand = [dozer, reforest]
    const dozerAction = legalizeBotAction(state, {
      type: 'play_card', cardId: dozer.id,
      move: { kind: 'pattern', origin: { row: 0, col: 0 }, rotation: 0 },
    })
    assert.equal(dozerAction.type, 'play_card')
    if (dozerAction.type !== 'play_card' || dozerAction.move.kind !== 'pattern') throw new Error('Falta Dozer')
    assert.deepEqual(dozerAction.move.origin, { row: 15, col: 10 })
    const reforestAction = legalizeBotAction(state, {
      type: 'play_card', cardId: reforest.id,
      move: { kind: 'reforest', action: 'place', positions: [{ row: 0, col: 0 }] },
    })
    assert.equal(reforestAction.type, 'play_card')
    if (reforestAction.type !== 'play_card' || reforestAction.move.kind !== 'reforest') throw new Error('Falta Reforest')
    assert.deepEqual(reforestAction.move.positions, [{ row: 15, col: 12 }])
    assert.equal(runAction(state, reforestAction).game.board[15][12].state, 'firebreak')
    const remove = { type: 'play_card' as const, cardId: reforest.id,
      move: { kind: 'reforest' as const, action: 'remove' as const, positions: [position(0, 0)] } }
    assert.deepEqual(legalizeBotAction(state, remove), remove)
  })

  it('descarta Dozer y Reforest cuando ninguna colocación mejora la defensa', () => {
    for (const name of ['Dozer Line', 'Reforest / Deforest']) {
      const state = game()
      state.activePlayerId = 'player-2'
      state.phase = 'main_action'
      const card = createDeck().find((entry) => entry.name === name)!
      state.players[1].hand = [card]
      const move = name === 'Dozer Line'
        ? { kind: 'pattern' as const, origin: position(3, 3), rotation: 0 as const }
        : { kind: 'reforest' as const, action: 'place' as const, positions: [position(3, 3)] }
      const action = legalizeBotAction(state, { type: 'play_card', cardId: card.id, move })
      assert.deepEqual(action, { type: 'discard', cardIds: [card.id] })
      assert.equal(chooseBotAction(state).action.type, 'discard')
      assert.equal(runAction(state, action).game.discardPile.some((entry) => entry.id === card.id), true)
    }
  })

  it('elige otra carta antes que colocar un cortafuego inútil', () => {
    const state = game()
    state.activePlayerId = 'player-2'
    state.phase = 'main_action'
    const dozer = createDeck().find((entry) => entry.name === 'Dozer Line')!
    const wind = createDeck().find((entry) => entry.name === 'Wind Shift E')!
    state.players[1].hand = [dozer, wind]
    const choice = chooseBotAction(state).action
    assert.equal(choice.type, 'play_card')
    if (choice.type !== 'play_card') throw new Error('Falta carta alternativa')
    assert.equal(choice.cardId, wind.id)
  })

  it('Scratch Line aplica el mismo filtro a todas sus fichas antes de jugar o descartar', () => {
    const state = game()
    state.activePlayerId = 'player-2'
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Scratch Line')!
    state.players[1].hand = [card]
    const action = legalizeBotAction(state, {
      type: 'play_card', cardId: card.id,
      move: { kind: 'pattern', origin: position(0, 4), rotation: 0 },
    })
    assert.equal(action.type, 'play_card')
    if (action.type !== 'play_card' || action.move.kind !== 'pattern' || card.effect.kind !== 'place_firebreak') {
      throw new Error('Falta patrón defensivo')
    }
    const points = patternPositions(card.effect.patterns[0], action.move.origin, action.move.rotation, action.move.mirror)
    assert.ok(points.every((point) => point.row + point.col > 4 &&
      point.row + point.col >= 30 - point.row - point.col))
    assert.doesNotThrow(() => runAction(state, action))

    for (const [row, col] of [[6, 7], [6, 8], [9, 7], [9, 8], [7, 6], [8, 6], [7, 9], [8, 9]]) {
      state.board[row][col].state = 'firebreak'
    }
    const discard = chooseBotAction(state).action
    assert.equal(discard.type, 'discard')
    assert.equal(runAction(state, discard).game.discardPile.some((entry) => entry.id === card.id), true)
  })

  it('Scratch Line puede bloquear fuego hacia el bot sin acercarse a una torre rival', () => {
    const state = game()
    state.activePlayerId = 'player-2'
    state.phase = 'main_action'
    for (const cell of state.board.flat()) cell.state = 'empty'
    state.board[15][8].state = 'fire'
    const card = createDeck().find((entry) => entry.name === 'Scratch Line')!
    if (card.effect.kind !== 'place_firebreak') throw new Error('Falta Scratch Line')
    state.players[1].hand = [card]
    const choice = chooseBotAction(state).action
    assert.equal(choice.type, 'play_card')
    if (choice.type !== 'play_card' || choice.move.kind !== 'pattern') throw new Error('Falta patrón')
    const points = patternPositions(card.effect.patterns[0], choice.move.origin, choice.move.rotation, choice.move.mirror)
    assert.equal(points.length, 2)
    assert.ok(points.every((point) => point.row + point.col > 4 &&
      point.row + point.col >= 30 - point.row - point.col))
    const result = runAction(state, legalizeBotAction(state, choice))
    assert.ok(points.every((point) => result.game.board[point.row][point.col].state === 'firebreak'))
  })

  it('no puntúa Explosion como ataque y considera el fuego nuevo al evaluar el obstáculo', () => {
    const state = game()
    state.activePlayerId = 'player-2'
    state.phase = 'main_action'
    for (const cell of state.board.flat()) cell.state = 'firebreak'
    for (let col = 8; col <= 15; col++) state.board[15][col].state = 'empty'
    state.board[15][8].state = 'fire'
    const card = createDeck().find((entry) => entry.name === 'Explosion')!
    state.players[1].hand = [card]
    assert.ok(defensiveFirebreakScore(state, state.players[1], [position(15, 8)], []) > 0)
    assert.ok(defensiveFirebreakScore(state, state.players[1], [position(15, 8)], [position(15, 9)]) <= 0)
    const proposed = { type: 'play_card' as const, cardId: card.id,
      move: { kind: 'explosion' as const, center: position(15, 8) } }
    assert.deepEqual(legalizeBotAction(state, proposed), { type: 'discard', cardIds: [card.id] })
    assert.equal(chooseBotAction(state).action.type, 'discard')
  })

  it('no considera útil una barrera cuando el fuego ya no alcanza la torre', () => {
    const state = game()
    state.phase = 'main_action'
    for (const [row, col] of [[6, 7], [6, 8], [9, 7], [9, 8], [7, 6], [8, 6], [7, 9], [8, 9]]) {
      state.board[row][col].state = 'firebreak'
    }
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    state.players[0].hand = [card]
    assert.equal(chooseBotAction(state).action.type, 'discard')
  })

  it('Shadow elige otra carta o pasa solo si no existe otra opción jugable', () => {
    const state = game()
    state.players[0].status = 'shadow'
    state.board[0][0].burnedTower = true
    state.phase = 'shadow_south'
    const dozer = createDeck().find((entry) => entry.name === 'Dozer Line')!
    const wind = createDeck().find((entry) => entry.name === 'Wind Shift E')!
    state.shadowCards = [dozer, wind]
    const proposed = { type: 'shadow_south' as const, cardId: dozer.id,
      move: { kind: 'pattern' as const, origin: position(3, 3), rotation: 0 as const } }
    const alternative = legalizeBotAction(state, proposed)
    assert.equal(alternative.type, 'shadow_south')
    if (alternative.type !== 'shadow_south') throw new Error('Falta alternativa')
    assert.equal(alternative.cardId, wind.id)
    assert.doesNotThrow(() => runAction(state, alternative))
    assert.throws(() => runAction(state, { type: 'shadow_south_skip', defensive: true }), /Solo se puede pasar/)
    state.shadowCards = [dozer]
    const skip = legalizeBotAction(state, proposed)
    assert.deepEqual(skip, { type: 'shadow_south_skip', defensive: true })
    assert.doesNotThrow(() => runAction(state, skip))
    assert.throws(() => runAction(state, { type: 'shadow_south_skip' }), /Solo se puede pasar/)
  })

  it('Shadow no puede pasar por defensa si existe una colocación defensiva útil', () => {
    const state = defensiveCorridor()
    state.players[1].status = 'shadow'
    state.phase = 'shadow_south'
    state.shadowCards = [createDeck().find((entry) => entry.name === 'Dozer Line')!]
    assert.throws(() => runAction(state, { type: 'shadow_south_skip', defensive: true }), /Solo se puede pasar/)
  })

  it('Shadow puede pasar por Explosion solo si no tiene otra carta jugable', () => {
    const state = game()
    state.players[0].status = 'shadow'
    state.board[0][0].burnedTower = true
    state.board[6][7].state = 'fire'
    state.phase = 'shadow_south'
    const explosion = createDeck().find((entry) => entry.name === 'Explosion')!
    const wind = createDeck().find((entry) => entry.name === 'Wind Shift E')!
    state.shadowCards = [explosion, wind]
    assert.throws(() => runAction(state, { type: 'shadow_south_skip', defensive: true }), /Solo se puede pasar/)
    const proposed = { type: 'shadow_south' as const, cardId: explosion.id,
      move: { kind: 'explosion' as const, center: position(6, 7) } }
    const alternative = legalizeBotAction(state, proposed)
    assert.equal(alternative.type, 'shadow_south')
    if (alternative.type !== 'shadow_south') throw new Error('Falta carta alternativa')
    assert.equal(alternative.cardId, wind.id)
    state.shadowCards = [explosion]
    const skip = legalizeBotAction(state, proposed)
    assert.deepEqual(skip, { type: 'shadow_south_skip', defensive: true })
    assert.doesNotThrow(() => runAction(state, skip))
  })

  it('elige y ejecuta una opción legal de una carta de viento sin cambiarlo al colocar fuego', () => {
    const state = game()
    state.phase = 'main_action'
    state.players[0].hand = [createDeck().find((card) => card.name === 'Wind Shift S')!]
    const choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'play_card')
    if (choice.action.type !== 'play_card' || choice.action.move.kind !== 'wind') throw new Error('Falta jugada de viento')
    assert.ok(['change', 'roll', 'place'].includes(choice.action.move.option))
    const result = runAction(state, choice.action)
    if (choice.action.move.option === 'place') assert.equal(result.game.wind, state.wind)
  })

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

  it('coloca cortafuegos defensivos junto a su propia torre y fuera de zonas de torre', () => {
    const state = game()
    state.phase = 'main_action'
    const card = createDeck().find((entry) => entry.name === 'Dozer Line')!
    state.players[0].hand = [card]
    for (const cell of state.board.flat()) {
      if (cell.state === 'eternal_flame') cell.state = 'firebreak'
      else cell.state = 'firebreak'
    }
    for (let col = 0; col <= 7; col++) state.board[0][col].state = 'empty'
    for (let row = 0; row <= 7; row++) state.board[row][7].state = 'empty'
    state.board[1][3].state = 'empty'
    state.board[1][5].state = 'empty'
    state.board[7][7].state = 'fire'
    const choice = chooseBotAction(state)
    assert.equal(choice.action.type, 'play_card')
    if (choice.action.type !== 'play_card' || choice.action.move.kind !== 'pattern') throw new Error('Falta patrón')
    const pattern = card.effect.kind === 'place_firebreak'
      ? card.effect.patterns[choice.action.move.patternIndex ?? 0] : undefined
    assert.ok(pattern)
    const points = patternPositions(pattern, choice.action.move.origin, choice.action.move.rotation, choice.action.move.mirror)
    assert.equal(points.length, 2)
    assert.ok(points.every((point) => state.board[point.row][point.col].towerArea === null))
    assert.ok(points.every((point) => point.row + point.col < 30 - point.row - point.col))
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
      if (choice.action.type === 'shadow_south_skip') {
        assert.ok(card.effect.kind === 'place_firebreak' || card.effect.kind === 'reforest_deforest' ||
          card.effect.kind === 'explosion', card.name)
      } else {
        assert.equal(choice.action.type, 'shadow_south', card.name)
      }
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
