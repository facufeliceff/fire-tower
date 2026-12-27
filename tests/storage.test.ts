import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, createInitialGameState } from '../src/engine/gameEngine.ts'
import { clearGame, loadGame, SAVE_KEY, saveGame } from '../src/ui/storage.ts'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value) },
    removeItem: (key: string) => { items.delete(key) },
  }
}

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('persistencia de partida', () => {
  it('guarda y recupera una partida avanzada con su registro', () => {
    const storage = memoryStorage()
    const initial = game()
    const advanced = applyAction(initial, { type: 'wind_advance', position: { row: 6, col: 7 } })
    const saved = { game: advanced, logs: [{ id: 1, text: 'Avanzó el viento', detail: 'Norte' }] }
    assert.equal(loadGame(storage), null)
    saveGame(storage, saved)
    assert.deepEqual(loadGame(storage), saved)
    assert.equal(loadGame(storage)?.game.phase, 'main_action')
    clearGame(storage)
    assert.equal(loadGame(storage), null)
  })

  it('recupera un turno Shadow parcialmente resuelto y una partida terminada', () => {
    const storage = memoryStorage()
    const state = game()
    state.players[0].status = 'shadow'
    state.phase = 'shadow_east'
    state.shadowDirections = ['E', 'S']
    saveGame(storage, { game: state, logs: [] })
    assert.deepEqual(loadGame(storage)?.game.shadowDirections, ['E', 'S'])
    state.phase = 'finished'
    state.result = 'won'
    state.winnerId = 'player-2'
    saveGame(storage, { game: state, logs: [] })
    assert.equal(loadGame(storage)?.game.winnerId, 'player-2')
  })

  it('conserva los bots y acepta guardados anteriores sin configuración', () => {
    const storage = memoryStorage()
    const state = game()
    saveGame(storage, { game: state, logs: [], botPlayerIds: ['player-2'] })
    assert.deepEqual(loadGame(storage)?.botPlayerIds, ['player-2'])
    saveGame(storage, { game: state, logs: [] })
    assert.equal(loadGame(storage)?.botPlayerIds, undefined)
    saveGame(storage, { game: state, logs: [], botPlayerIds: ['missing'] })
    assert.throws(() => loadGame(storage), /dañada|incompatible/)
  })

  it('migra las cuatro cartas Gust anteriores sin alterar el resto del mazo', () => {
    const storage = memoryStorage()
    const state = game()
    const expected = structuredClone(state)
    for (const pile of [state.deck, state.discardPile, state.shadowCards, ...state.players.map((player) => player.hand)]) {
      for (let i = 0; i < pile.length; i++) {
        const match = /^([1-4])-4$/.exec(pile[i].id)
        if (match) pile[i] = { name: 'Gust / Wind Die', category: 'wind', effect: { kind: 'wind_die' }, id: `5-${match[1]}` }
      }
    }
    saveGame(storage, { game: state, logs: [] })
    const migrated = loadGame(storage)!
    assert.deepEqual(migrated.game, expected)
    saveGame(storage, migrated)
    assert.deepEqual(loadGame(storage), migrated)
  })

  it('rechaza guardados corruptos, incompatibles o incompletos sin borrarlos', () => {
    const storage = memoryStorage()
    for (const raw of ['{', '{"version":99,"saved":{}}', '{"version":1,"saved":{"game":{"players":[]},"logs":[]}}']) {
      storage.setItem(SAVE_KEY, raw)
      assert.throws(() => loadGame(storage), /dañada|incompatible/)
      assert.equal(storage.getItem(SAVE_KEY), raw)
    }
  })

  it('propaga errores del almacenamiento para que la interfaz los informe', () => {
    const blocked = {
      getItem: () => { throw new Error('bloqueado') },
      setItem: () => { throw new Error('bloqueado') },
      removeItem: () => { throw new Error('bloqueado') },
    }
    assert.throws(() => loadGame(blocked), /bloqueado/)
    assert.throws(() => saveGame(blocked, { game: game(), logs: [] }), /bloqueado/)
    assert.throws(() => clearGame(blocked), /bloqueado/)
  })
})
