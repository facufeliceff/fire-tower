import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { windDestinations } from '../src/engine/validators.ts'
import { AuthoritativeGame, gameView, isAction, isSnapshot } from '../src/ui/protocol.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const createGame = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('protocolo online', () => {
  it('solo envía la mano propia y nunca transmite el mazo ni las cartas de Shadow ajenas', () => {
    const game = createGame()
    game.shadowCards = [game.deck[0]]
    const host = gameView(game, 'player-1')
    const guest = gameView(game, 'player-2')
    assert.deepEqual(host.players[0].hand, game.players[0].hand)
    assert.deepEqual(host.players[1].hand, [])
    assert.deepEqual(guest.players[0].hand, [])
    assert.deepEqual(guest.players[1].hand, game.players[1].hand)
    assert.deepEqual(guest.shadowCards, [])
    assert.deepEqual(guest.deck, [])
    assert.deepEqual(guest.discardPile, [])
    assert.equal(guest.deckCount, game.deck.length)
    assert.equal(guest.players[0].handCount, game.players[0].hand.length)
    const transmitted = JSON.stringify(guest)
    for (const card of [...game.players[0].hand, ...game.deck]) {
      assert.equal(transmitted.includes(`"id":"${card.id}"`), false)
    }
  })

  it('el host valida turno, revisión, forma de acciones y reglas antes de avanzar', () => {
    const game = createGame()
    const room = new AuthoritativeGame(game)
    const action = { type: 'wind_advance', position: windDestinations(game.board, game.wind)[0] }
    assert.throws(() => room.apply('player-2', 0, action), /turno/)
    assert.throws(() => room.apply('player-1', 0, { type: 'wind_advance', position: { row: -1, col: 7 } }), /inválida/)
    assert.throws(() => room.apply('player-1', 0, { type: 'wind_advance', position: { row: 0, col: 0 } }))
    assert.equal(room.snapshot('player-1').revision, 0)
    room.apply('player-1', 0, action)
    assert.equal(room.snapshot('player-2').game.phase, 'main_action')
    const wire = JSON.parse(JSON.stringify(room.snapshot('player-2'), (_key, value) => value === undefined ? null : value))
    assert.ok(isSnapshot(wire, 'player-2'))
    assert.throws(() => room.apply('player-1', 0, action), /estado cambió/)
    const host = room.snapshot('player-1')
    room.apply('player-1', host.revision, { type: 'discard', cardIds: [host.game.players[0].hand[0].id] })
    const guest = room.snapshot('player-2')
    assert.equal(guest.game.activePlayerId, 'player-2')
    assert.ok(isSnapshot(guest, 'player-2'))
    assert.equal(isSnapshot(guest, 'player-1'), false)
    room.apply('player-2', guest.revision, {
      type: 'wind_advance', position: windDestinations(guest.game.board, guest.game.wind)[0],
    })
    assert.equal(room.snapshot('player-1').revision, 3)
    assert.deepEqual(room.snapshot('player-1').game.board, room.snapshot('player-2').game.board)
  })

  it('publica los nombres descartados y robados en el registro del rival', () => {
    const game = createGame()
    game.phase = 'main_action'
    const discarded = game.players[0].hand[0]
    const drawn = game.deck[0]
    const room = new AuthoritativeGame(game)
    room.apply('player-1', 0, { type: 'discard', cardIds: [discarded.id] })
    const entry = room.snapshot('player-2').logs[0]
    assert.match(entry.text, new RegExp(discarded.name))
    assert.ok(entry.detail?.includes(drawn.name))
  })

  it('sincroniza las tres opciones de viento y rechaza mensajes inconsistentes', () => {
    for (const option of ['change', 'roll', 'place'] as const) {
      const game = createGame()
      game.phase = 'main_action'
      game.wind = 'S'
      const card = game.players[0].hand.find((entry) => entry.effect.kind === 'wind_shift')!
      assert.equal(card.effect.kind, 'wind_shift')
      if (card.effect.kind !== 'wind_shift') throw new Error('Falta carta de viento')
      const position = windDestinations(game.board, card.effect.direction)[0]
      const move = option === 'place' ? { kind: 'wind', option, position } : { kind: 'wind', option }
      const room = new AuthoritativeGame(game)
      room.apply('player-1', 0, { type: 'play_card', cardId: card.id, move })
      const host = room.snapshot('player-1')
      const guest = room.snapshot('player-2')
      assert.deepEqual(host.game.board, guest.game.board)
      assert.equal(host.game.wind, guest.game.wind)
      assert.ok(guest.logs[0].detail?.includes('Opción:'))
      if (option === 'place') assert.equal(guest.game.wind, 'S')
      if (option === 'roll') assert.notEqual(guest.game.wind, 'S')
    }
    assert.equal(isAction({ type: 'play_card', cardId: '1-1', move: { kind: 'wind', option: 'place' } }), false)
    assert.equal(isAction({ type: 'play_card', cardId: '1-1', move: { kind: 'wind', option: 'roll', position: { row: 1, col: 1 } } }), false)
  })

  it('rechaza mensajes malformados y no acepta datos privados en snapshots', () => {
    assert.equal(isAction({ type: 'shadow_south_skip', defensive: true }), false)
    assert.equal(isAction({ type: 'discard', cardIds: [null] }), false)
    assert.equal(isAction({ type: 'shadow_east_step', position: { row: 2.5, col: 3 } }), false)
    assert.equal(isAction({ type: 'play_card', cardId: 'a', move: { kind: 'pattern', origin: { row: 4, col: 4 }, rotation: '90' } }), false)
    const room = new AuthoritativeGame(createGame())
    const guest = room.snapshot('player-2')
    guest.game.players[0].hand = room.snapshot('player-1').game.players[0].hand
    assert.equal(isSnapshot(guest, 'player-2'), false)
  })
})
