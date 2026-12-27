import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createInitialGameState } from '../src/engine/gameEngine.ts'
import { soundEvents } from '../src/ui/soundEvents.ts'
import { gameView } from '../src/ui/protocol.ts'

const permutation = (size: number) => Array.from({ length: size }, (_, i) => i)
const game = () => createInitialGameState(2, {
  random: { dice: ['N'], shuffles: [permutation(52), permutation(26)] },
  startingPlayerId: 'player-1',
})

describe('eventos de sonido', () => {
  it('detecta la carta y los cambios reales de fuego, agua y cortafuegos', () => {
    const before = game()
    before.board[5][5].state = 'fire'
    const after = structuredClone(before)
    after.board[5][5].state = 'empty'
    assert.deepEqual(soundEvents(before, after, { id: 1, text: 'Jugador 1: jugó Air Drop.' }), ['card', 'water'])

    after.board[5][5].state = 'firebreak'
    after.board[6][5].state = 'fire'
    assert.deepEqual(soundEvents(before, after, { id: 2, text: 'Jugador 1: jugó Explosion.' }), ['card', 'fire', 'firebreak'])
    assert.deepEqual(soundEvents(before, before, { id: 3, text: 'Jugador 1: omitió el avance bloqueado.' }), [])
  })

  it('detecta viento y cartas ocultas del rival en una vista online sin duplicar efectos', () => {
    const before = gameView(game(), 'player-2')
    const after = structuredClone(before)
    after.board[6][5].state = 'fire'
    assert.deepEqual(soundEvents(before, after, { id: 1, text: 'Jugador 1: jugó Wind Shift N como Shadow.' }),
      ['card', 'fire', 'wind'])
    after.wind = 'E'
    assert.deepEqual(soundEvents(before, after, { id: 2, text: 'Jugador 1: jugó Wind Shift E.' }),
      ['card', 'fire', 'wind'])
  })

  it('detecta Firestorm completo o parcial y una torre recién destruida', () => {
    const before = game()
    const after = structuredClone(before)
    after.board[6][5].state = 'fire'
    after.partialFirestormsResolved++
    after.players[0].status = 'shadow'
    assert.deepEqual(soundEvents(before, after, { id: 1, text: 'Jugador 1: descartó Ember.' }), ['firestorm', 'towerFall'])
    assert.deepEqual(soundEvents(before, after, { id: 1, text: 'Jugador 1: jugó Air Drop.' }), ['card', 'firestorm', 'water', 'towerFall'])
    const later = structuredClone(after)
    later.firestormsResolved++
    assert.deepEqual(soundEvents(after, later, { id: 2, text: 'Jugador 2: repuso su mano.' }), ['firestorm'])
    assert.deepEqual(soundEvents(later, later, { id: 3, text: 'Jugador 2: tiró el dado de Shadow.' }), [])
  })
})
