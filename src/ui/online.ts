import Peer from 'peerjs'
import type { DataConnection } from 'peerjs'
import type { GameAction } from '../engine/gameEngine.ts'
import { newGame } from './game.ts'
import { AuthoritativeGame, isSnapshot } from './protocol.ts'
import type { OnlineSnapshot } from './protocol.ts'

export type OnlineStatus = 'connecting' | 'waiting' | 'connected' | 'disconnected' | 'error'
export type OnlineState = {
  role: 'host' | 'guest'
  status: OnlineStatus
  code: string
  playerId: string
  snapshot: OnlineSnapshot | null
  pending: boolean
  error: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function roomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return `firetower-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

export function validRoomCode(code: string): boolean {
  return /^firetower-[0-9a-f]{24}$/.test(code)
}

export class OnlineRoom {
  private peer: Peer
  private connection: DataConnection | null = null
  private game: AuthoritativeGame | null = null
  private stopped = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private state: OnlineState
  private readonly onChange: (state: OnlineState) => void

  constructor(role: 'host' | 'guest', code: string, onChange: (state: OnlineState) => void) {
    this.onChange = onChange
    const room = role === 'host' ? roomCode() : code.trim().toLowerCase()
    if (!validRoomCode(room)) throw new Error('El código de sala no es válido.')
    this.state = { role, status: 'connecting', code: room, playerId: role === 'host' ? 'player-1' : 'player-2', snapshot: null, pending: false, error: '' }
    this.peer = role === 'host' ? new Peer(room) : new Peer()
    this.emit()
    this.timer = setTimeout(() => this.fail('No se pudo conectar. Verificá el código, la red y volvé a intentar.'), 25000)
    this.peer.on('open', () => {
      if (this.stopped) return
      if (role === 'host') {
        this.clearTimer()
        this.setState({ status: 'waiting' })
      } else {
        this.attach(this.peer.connect(room, { reliable: true, serialization: 'binary' }))
      }
    })
    this.peer.on('connection', (conn) => {
      if (role !== 'host' || this.connection || this.game) {
        conn.on('open', () => { conn.send({ type: 'rejected', message: 'La sala ya está ocupada.' }); conn.close() })
        return
      }
      this.attach(conn)
    })
    this.peer.on('error', (error) => this.fail(`Error de conexión: ${error.message}`))
    this.peer.on('disconnected', () => this.fail('Se perdió la conexión con el servicio de señalización.'))
    this.peer.on('close', () => { if (!this.stopped) this.fail('La conexión se cerró.') })
  }

  private emit(): void { this.onChange({ ...this.state }) }
  private setState(update: Partial<OnlineState>): void {
    if (this.stopped) return
    this.state = { ...this.state, ...update }
    this.emit()
  }
  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
  private fail(message: string): void {
    if (this.stopped) return
    this.clearTimer()
    this.setState({ status: this.state.snapshot ? 'disconnected' : 'error', pending: false, error: message })
    this.stopped = true
    this.connection?.close()
    this.peer.destroy()
  }
  private attach(conn: DataConnection): void {
    this.connection = conn
    conn.on('open', () => {
      if (this.stopped) return
      this.clearTimer()
      if (this.state.role === 'host') {
        this.game = new AuthoritativeGame(newGame(2))
        this.publish()
      } else {
        this.timer = setTimeout(() => this.fail('El anfitrión no envió el estado de la partida.'), 25000)
      }
    })
    conn.on('data', (data) => this.receive(data))
    conn.on('error', (error) => this.fail(`Error de conexión: ${error.message}`))
    conn.on('close', () => this.fail('El otro jugador se desconectó. La sala terminó.'))
  }
  private publish(): void {
    if (!this.game || !this.connection?.open) throw new Error('No hay una conexión activa.')
    this.connection.send({ type: 'snapshot', snapshot: this.game.snapshot('player-2') })
    this.setState({ snapshot: this.game.snapshot('player-1'), status: 'connected', pending: false, error: '' })
  }
  private receive(data: unknown): void {
    if (this.stopped) return
    if (!isObject(data) || typeof data.type !== 'string') {
      this.fail('El otro jugador envió un mensaje inválido.')
      return
    }
    if (this.state.role === 'host') {
      if (data.type !== 'action' || !this.game || typeof data.revision !== 'number' ||
          !Number.isSafeInteger(data.revision)) {
        this.fail('El invitado envió un mensaje inválido.')
        return
      }
      try {
        this.game.apply('player-2', data.revision, data.action)
        this.publish()
      } catch (error) {
        this.connection?.send({ type: 'action-error', message: error instanceof Error ? error.message : 'Acción inválida.', snapshot: this.game.snapshot('player-2') })
      }
      return
    }
    if (data.type === 'rejected') {
      this.fail(typeof data.message === 'string' ? data.message : 'El anfitrión rechazó la conexión.')
      return
    }
    if ((data.type !== 'snapshot' && data.type !== 'action-error') || !isSnapshot(data.snapshot, 'player-2')) {
      this.fail('El anfitrión envió un estado inválido.')
      return
    }
    if (this.state.snapshot && data.snapshot.revision < this.state.snapshot.revision) {
      this.fail('Se recibió un estado anterior al actual.')
      return
    }
    if (data.type === 'action-error' && typeof data.message !== 'string') {
      this.fail('El anfitrión envió un error inválido.')
      return
    }
    this.clearTimer()
    this.setState({ status: 'connected', snapshot: data.snapshot, pending: false, error: data.type === 'action-error' && typeof data.message === 'string' ? data.message : '' })
  }

  act(action: GameAction): void {
    if (this.state.status !== 'connected' || !this.state.snapshot || !this.connection?.open || this.state.pending) {
      throw new Error('La conexión no está lista.')
    }
    if (this.state.snapshot.game.activePlayerId !== this.state.playerId) throw new Error('No es tu turno.')
    if (this.state.role === 'host') {
      if (!this.game) throw new Error('No hay una partida activa.')
      this.game.apply('player-1', this.state.snapshot.revision, action)
      this.publish()
    } else {
      this.connection.send({ type: 'action', revision: this.state.snapshot.revision, action })
      this.setState({ pending: true, error: '' })
      this.timer = setTimeout(() => this.fail('El anfitrión no respondió a la jugada.'), 25000)
    }
  }

  close(): void {
    this.stopped = true
    this.clearTimer()
    this.connection?.close()
    this.peer.destroy()
  }
}
