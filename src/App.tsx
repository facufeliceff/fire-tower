import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowUp, Check, ChevronRight, CircleHelp, Clock3, Droplets, Flame, Hand, Layers2, RotateCw, Shield, Sparkles, Swords, Trash2, Trees, Wind } from 'lucide-react'
import type { CardMove, GameAction } from './engine/gameEngine.ts'
import { chooseBotAction } from './engine/bot.ts'
import { TOWERS } from './engine/types.ts'
import type { Card, Position, TowerId, WindDirection } from './engine/types.ts'
import { cellAt, InvalidMoveError, isFire, neighbors, rotatePattern, validateFire, validateFirebreaks, windDestinations } from './engine/validators.ts'
import type { Rotation } from './engine/validators.ts'
import { cardPattern, describeCard, directionName, moveAt, newGame, previewCard, runAction, samePosition } from './ui/game.ts'
import { clearGame, loadGame, saveGame } from './ui/storage.ts'
import type { SavedGame } from './ui/storage.ts'
import { OnlineRoom } from './ui/online.ts'
import type { OnlineState } from './ui/online.ts'
import { CARD_ARTWORK, TOWER_ARTWORK } from './ui/artwork.ts'
import './App.css'

type Mode = 'card' | 'discard' | 'bucket' | 'reckless' | 'reforest-place' | 'reforest-remove' | null
const towerNames: Record<TowerId, string> = { northwest: 'Noroeste', northeast: 'Noreste', southwest: 'Suroeste', southeast: 'Sureste' }
const colors: Record<TowerId, string> = { northwest: 'Azul', northeast: 'Verde', southwest: 'Roja', southeast: 'Amarilla' }
const windAngles: Record<WindDirection, number> = { N: 0, E: 90, S: 180, W: 270 }
const categoryNames = { fire: 'Fuego', water: 'Agua', firebreak: 'Cortafuego', wind: 'Viento', event: 'Evento' }

function TowerIcon({ towerId }: { towerId: TowerId }) {
  const image = TOWER_ARTWORK[towerId]
  if (image) return <img src={image} alt="" data-tower-id={towerId} />
  return <svg viewBox="0 0 32 40" aria-hidden="true" data-tower-id={towerId}>
    <path d="M10 19 5 37h4l3-10h8l3 10h4l-5-18z" fill="#3b2416" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="m8 34 15-12M24 34 9 22M8 29h16M6 37h20" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M5 11h22v11H5z" fill="#3a281b" stroke="currentColor" strokeWidth="1.4" />
    <path d="M3 11 16 2l13 9z" fill="#533521" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M16 3v7M8 10l8-5 8 5" fill="none" stroke="currentColor" strokeWidth=".8" />
    <path d="M12 14h8v6h-8z" fill="#efb663" stroke="#eacb87" strokeWidth=".8" />
  </svg>
}

function EternalBlaze() {
  return <span className="eternal-blaze" aria-hidden="true"><span className="embers"><i /><i /><i /><i /><i /><i /></span><svg viewBox="0 0 100 120">
    <path fill="#ad290b" d="M50 4c5 27 25 25 20 47 10-6 13-17 13-17 18 27 16 51 3 66-9 11-22 16-36 16S23 111 14 100C0 82 9 57 21 47c-1 14 6 17 9 18-3-26 16-29 20-61z"/>
    <path fill="#f35f12" d="M52 22c3 23 22 26 16 47 8-3 11-12 11-12 10 22 2 50-28 55-30-2-40-26-26-48 1 10 7 13 11 13-4-22 13-30 16-55z"/>
    <path fill="#ffc247" d="M52 51c4 15 15 19 13 31 5-2 7-7 7-7 6 14-1 30-20 33-20 0-27-15-19-29 2 7 6 8 9 8-2-13 9-21 10-36z"/>
    <path fill="#fff1b1" d="M51 79c6 8 12 13 9 21-2 5-6 7-10 7-10 0-15-11-7-20 0 5 3 6 4 6 0-6 4-10 4-14z"/>
  </svg></span>
}

function CardDiagram({ card, selected, patternIndex, rotation, mirror }: {
  card: Card; selected: boolean; patternIndex: number; rotation: Rotation; mirror: boolean
}) {
  const pattern = cardPattern(card, selected ? patternIndex : 0)
  const image = CARD_ARTWORK[card.id]
  if (!pattern) {
    const Icon = card.category === 'fire' ? Flame : card.category === 'water' ? Droplets : card.category === 'wind' ? Wind : Shield
    return <span className="card-diagram card-diagram-symbol" data-card-id={card.id} aria-hidden="true">{image ? <img className="card-artwork" src={image} alt="" /> : <Icon size={28} />}</span>
  }
  const offsets = rotatePattern(pattern.offsets, selected ? rotation : 0, selected && mirror)
  const minX = Math.min(...offsets.map((p) => p.dx))
  const maxX = Math.max(...offsets.map((p) => p.dx))
  const minY = Math.min(...offsets.map((p) => p.dy))
  const maxY = Math.max(...offsets.map((p) => p.dy))
  return <span className="card-diagram" data-card-id={card.id} aria-hidden="true">{image && <img className="card-artwork" src={image} alt="" />}<span className="diagram-grid" style={{ gridTemplateColumns: `repeat(${maxX - minX + 1}, 1fr)` }}>
    {Array.from({ length: (maxX - minX + 1) * (maxY - minY + 1) }, (_, index) => {
      const x = index % (maxX - minX + 1) + minX
      const y = Math.floor(index / (maxX - minX + 1)) + minY
      return <span key={index} className={offsets.some((p) => p.dx === x && p.dy === y) ? 'diagram-filled' : ''} />
    })}
  </span></span>
}

function loadInitialGame(): { saved: SavedGame | null; error: string } {
  try {
    return { saved: loadGame(window.localStorage), error: '' }
  } catch (error) {
    return {
      saved: null,
      error: `No se pudo recuperar la partida: ${error instanceof Error ? error.message : 'almacenamiento no disponible.'}`,
    }
  }
}

function App() {
  const [playerCount, setPlayerCount] = useState(2)
  const [playerTypes, setPlayerTypes] = useState<('human' | 'bot')[]>(['human', 'human', 'human', 'human'])
  const [initial] = useState(loadInitialGame)
  const [saved, setSaved] = useState<SavedGame | null>(initial.saved)
  const [screen, setScreen] = useState<'home' | 'local' | 'online'>(initial.saved ? 'local' : 'home')
  const [online, setOnline] = useState<OnlineState | null>(null)
  const [roomCode, setRoomCode] = useState('')
  const [roomError, setRoomError] = useState('')
  const room = useRef<OnlineRoom | null>(null)
  const [storageError, setStorageError] = useState(initial.error)
  const [mode, setMode] = useState<Mode>(null)
  const [cardId, setCardId] = useState<string | null>(null)
  const [cardIds, setCardIds] = useState<string[]>([])
  const [points, setPoints] = useState<Position[]>([])
  const [hover, setHover] = useState<Position | null>(null)
  const [rotation, setRotation] = useState<Rotation>(0)
  const [patternIndex, setPatternIndex] = useState(0)
  const [mirror, setMirror] = useState(false)
  const [error, setError] = useState('')
  const [cover, setCover] = useState(initial.saved?.game.result === 'playing' &&
    !initial.saved.botPlayerIds?.includes(initial.saved.game.activePlayerId))
  const [showRules, setShowRules] = useState(false)

  useEffect(() => () => { room.current?.close() }, [])

  const isOnline = screen === 'online'
  const game = isOnline ? online?.snapshot?.game ?? null : screen === 'local' ? saved?.game ?? null : null
  const logs = isOnline ? online?.snapshot?.logs ?? [] : saved?.logs ?? []
  const active = game?.players.find((p) => p.id === game.activePlayerId)
  const botTurn = screen === 'local' && !!active && !!saved?.botPlayerIds?.includes(active.id)
  const ownPlayer = isOnline ? game?.players.find((p) => p.id === online?.playerId) : active
  const myTurn = !botTurn && (!isOnline || (online?.status === 'connected' && !online.pending && game?.activePlayerId === online.playerId))
  const hand = game?.phase === 'shadow_south' && (!isOnline || myTurn) ? game.shadowCards : ownPlayer?.hand ?? []
  const card = hand.find((c) => c.id === cardId)
  const pattern = card ? cardPattern(card, patternIndex) : undefined

  function resetSelection() {
    setMode(null)
    setCardId(null)
    setCardIds([])
    setPoints([])
    setHover(null)
    setRotation(0)
    setPatternIndex(0)
    setMirror(false)
    setError('')
  }

  function commit(next: SavedGame) {
    try {
      saveGame(window.localStorage, next)
      setStorageError('')
    } catch (caught) {
      setStorageError(`No se pudo guardar la partida: ${caught instanceof Error ? caught.message : 'almacenamiento no disponible.'} La partida sigue activa, pero podría perderse al recargar.`)
    }
    setSaved(next)
  }

  function newGameScreen(confirmReset: boolean) {
    if (confirmReset && !window.confirm('¿Empezar una nueva partida? Se borrará la partida guardada.')) return
    try {
      clearGame(window.localStorage)
    } catch (caught) {
      setStorageError(`No se pudo borrar la partida guardada: ${caught instanceof Error ? caught.message : 'almacenamiento no disponible.'}`)
      return
    }
    setSaved(null)
    setScreen('home')
    setStorageError('')
    resetSelection()
    setCover(false)
    setShowRules(false)
  }

  function start() {
    if (saved && !window.confirm('Ya hay una partida local guardada. ¿Reemplazarla?')) return
    const initial = newGame(playerCount)
    const botPlayerIds = initial.players.filter((_, index) => playerTypes[index] === 'bot').map((p) => p.id)
    commit({ game: initial, botPlayerIds, logs: [{ id: 0, text: `Comienza una partida de ${playerCount} jugadores.`, detail: `Viento inicial: ${directionName[initial.wind]}.` }] })
    setScreen('local')
    resetSelection()
    setCover(!botPlayerIds.includes(initial.activePlayerId))
  }

  function perform(action: GameAction, description: string) {
    if (!game || !active) return
    try {
      if (isOnline) {
        if (!room.current) throw new Error('No hay una sala conectada.')
        room.current.act(action)
        resetSelection()
        return
      }
      const result = runAction(game, action)
      const next = result.game
      const details: string[] = []
      if (result.dice.length) details.push(`Dado: ${result.dice.map((d) => directionName[d]).join(', ')}`)
      if (result.shuffles) details.push('Se mezcló el descarte')
      if (game.wind !== next.wind) details.push(`Viento: ${directionName[next.wind]}`)
      const burned = next.players.filter((p, i) => game.players[i].status === 'active' && p.status === 'shadow')
      if (burned.length) details.push(`${burned.map((p) => p.name).join(' y ')} ${burned.length > 1 ? 'perdieron sus torres' : 'perdió su torre'}`)
      if (next.firestormsResolved > game.firestormsResolved) details.push(`¡Firestorm! ×${next.firestormsResolved - game.firestormsResolved}`)
      if (next.partialFirestormsResolved > game.partialFirestormsResolved) details.push(`Firestorm parcial ×${next.partialFirestormsResolved - game.partialFirestormsResolved}`)
      commit({ game: next, botPlayerIds: saved?.botPlayerIds, logs: [{ id: (logs[0]?.id ?? -1) + 1, text: `${active.name}${botTurn ? ' (Bot)' : ''}: ${description}`, detail: details.join(' · ') || undefined }, ...logs] })
      resetSelection()
      if (next.activePlayerId !== game.activePlayerId && next.result === 'playing') {
        setCover(!saved?.botPlayerIds?.includes(next.activePlayerId))
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo completar la jugada.')
    }
  }

  const playBotTurn = useEffectEvent(() => {
    if (!game) return
    try {
      const choice = chooseBotAction(game)
      perform(choice.action, choice.description)
    } catch (caught) {
      setError(`No se pudo completar el turno del bot: ${caught instanceof Error ? caught.message : 'error desconocido.'}`)
    }
  })

  useEffect(() => {
    if (!botTurn || !game || game.result !== 'playing' || cover) return
    const timer = window.setTimeout(() => playBotTurn(), 650)
    return () => window.clearTimeout(timer)
  }, [botTurn, game, cover])

  function selectCard(nextCard: Card) {
    setError('')
    if (!myTurn) return
    if (mode === 'discard' || mode === 'reckless') {
      setCardIds((previous) => previous.includes(nextCard.id) ? previous.filter((id) => id !== nextCard.id) : [...previous, nextCard.id])
      return
    }
    if (game?.phase !== 'main_action' && game?.phase !== 'shadow_south') return
    setMode('card')
    setCardId(nextCard.id)
    setPoints([])
    setPatternIndex(0)
    setRotation(0)
    setMirror(false)
  }

  function togglePoint(point: Position) {
    setPoints((previous) => previous.some((p) => samePosition(p, point))
      ? previous.filter((p) => !samePosition(p, point))
      : [...previous, point])
  }

  function playCard(move: CardMove) {
    if (!card || !game) return
    const action: GameAction = game.phase === 'shadow_south'
      ? { type: 'shadow_south', cardId: card.id, move }
      : { type: 'play_card', cardId: card.id, move }
    perform(action, `jugó ${card.name}.`)
  }

  const validOrigins = game && card && mode === 'card'
    ? new Set(game.board.flat().filter((cell) =>
      previewCard(game, card, cell.position, rotation, patternIndex, mirror).valid,
    ).map(({ position: p }) => `${p.row},${p.col}`))
    : new Set<string>()

  const preview = game && card && mode === 'card' && hover
    ? previewCard(game, card, hover, rotation, patternIndex, mirror) : null
  const windCells = game && game.phase === 'wind_advance' && !mode
    ? windDestinations(game.board, game.wind) : []

  function clickCell(point: Position) {
    if (!game || !active || (!isOnline && cover) || !myTurn || game.result !== 'playing') return
    const cell = cellAt(game.board, point)!
    if (mode === 'bucket' || mode === 'reckless' || mode === 'reforest-remove' ||
        (mode === 'card' && card?.effect.kind === 'extinguish' && card.effect.selection.kind === 'any')) {
      togglePoint(point)
      setError('')
      return
    }
    if (mode === 'reforest-place') {
      playCard({ kind: 'reforest', action: 'place', positions: [point] })
      return
    }
    if (mode === 'card' && card) {
      const move = moveAt(card, point, rotation, patternIndex, mirror)
      if (move) playCard(move)
      return
    }
    if (game.phase === 'wind_advance') {
      perform({ type: 'wind_advance', position: point }, `avanzó el fuego hacia ${directionName[game.wind]}.`)
    } else if (game.phase === 'shadow_action' && game.shadowDirections[0] === 'N') {
      perform({ type: 'shadow_north', position: point }, 'colocó una gema como Shadow.')
    } else if (game.phase === 'shadow_action' && game.shadowDirections[0] === 'W' && cell.state === 'firebreak') {
      perform({ type: 'shadow_west', remove: point }, 'quitó un cortafuego como Shadow.')
    } else if (game.phase === 'shadow_east') {
      perform({ type: 'shadow_east_step', position: point }, `avanzó una gema hacia ${directionName[game.shadowDirections[0]]} como Shadow.`)
    }
  }

  function toggleMode(next: Mode) {
    resetSelection()
    setMode(next)
  }

  function confirmSelection() {
    if (!game || !active) return
    if (mode === 'discard') perform({ type: 'discard', cardIds }, `descartó ${cardIds.length} ${cardIds.length === 1 ? 'carta' : 'cartas'} y repuso su mano.`)
    else if (mode === 'bucket') perform({ type: 'bucket', positions: points }, 'usó Bucket.')
    else if (mode === 'reckless') perform({ type: 'reckless_abandon', cardIds, positions: points }, 'usó Reckless Abandon.')
    else if (mode === 'reforest-remove') playCard({ kind: 'reforest', action: 'remove', positions: points })
    else if (mode === 'card' && card?.effect.kind === 'extinguish') playCard({ kind: 'positions', positions: points })
  }

  function cellHint(point: Position): boolean {
    if (!game || !active || !myTurn) return false
    const cell = cellAt(game.board, point)!
    if (mode === 'bucket') return cell.state === 'fire' && cell.towerArea === active.towerId
    if (mode === 'reforest-remove') return cell.state === 'firebreak'
    if (mode === 'reforest-place') {
      try { validateFirebreaks(game.board, [point]); return true } catch (caught) {
        if (!(caught instanceof InvalidMoveError)) throw caught
        return false
      }
    }
    if (mode === 'reckless') {
      if (cell.state !== 'empty' || cell.burnedTower) return false
      return neighbors(point).some((n) => isFire(cellAt(game.board, n)) || points.some((p) => p.row === n.row && p.col === n.col))
    }
    if (mode === 'card' && card?.effect.kind === 'extinguish' && card.effect.selection.kind === 'any') return cell.state === 'fire' && !cell.towerArea
    if (mode === 'card') return validOrigins.has(`${point.row},${point.col}`)
    if (mode) return false
    if (game.phase === 'wind_advance') return windCells.some((p) => samePosition(p, point))
    if (game.phase === 'shadow_action' && game.shadowDirections[0] === 'N') {
      try { validateFire(game.board, [point]); return true } catch (caught) {
        if (!(caught instanceof InvalidMoveError)) throw caught
        return false
      }
    }
    if (game.phase === 'shadow_action' && game.shadowDirections[0] === 'W') return cell.state === 'firebreak'
    if (game.phase === 'shadow_east') return windDestinations(game.board, game.shadowDirections[0]).some((p) => samePosition(p, point))
    return false
  }

  function rotate() {
    if (!pattern || pattern.rotations.length < 2) return
    const next = pattern.rotations[(pattern.rotations.indexOf(rotation) + 1) % pattern.rotations.length]
    setRotation(next)
  }

  const phaseLabel = !game ? '' : game.phase === 'wind_advance' ? 'Paso 1 · Avance del viento' :
    game.phase === 'main_action' ? 'Paso 2 · Acción principal' :
      game.phase === 'finished' ? 'Partida finalizada' : 'Turno de Shadow'
  const instruction = !game ? '' : mode === 'discard' ? 'Seleccioná las cartas que querés descartar.' :
    mode === 'bucket' ? 'Seleccioná hasta 3 gemas alineadas en tu torre.' :
      mode === 'reckless' ? 'Seleccioná 3 cartas de agua o cortafuego y 2 casillas conectadas al fuego.' :
        mode === 'reforest-place' ? 'Elegí una casilla para colocar el cortafuego.' :
          mode === 'reforest-remove' ? 'Seleccioná 1 o 2 cortafuegos para quitar.' :
            mode === 'card' && card ? describeCard(card) :
              game.phase === 'wind_advance' ? `Elegí una casilla marcada para avanzar hacia el ${directionName[game.wind]}.` :
                game.phase === 'main_action' ? 'Elegí una carta para jugar o descartá cartas de tu mano.' :
                  game.phase === 'shadow_east' ? `Colocá una gema hacia el ${directionName[game.shadowDirections[0]]}. Quedan ${game.shadowDirections.length} tiradas.` :
                    game.phase === 'shadow_south' ? 'Elegí una de las cartas robadas para jugar.' :
                      game.phase === 'shadow_action' && game.shadowDirections[0] === 'N' ? 'Colocá una gema adyacente al fuego.' :
                        game.phase === 'shadow_action' && game.shadowDirections[0] === 'W' ? 'Quitá un cortafuego o elegí una dirección de viento.' :
                          'Tirá el dado para resolver tu turno de Shadow.'

  function connectOnline(role: 'host' | 'guest') {
    setRoomError('')
    try {
      room.current?.close()
      room.current = new OnlineRoom(role, roomCode, setOnline)
      setScreen('online')
      resetSelection()
      setCover(false)
    } catch (caught) {
      setRoomError(caught instanceof Error ? caught.message : 'No se pudo abrir la sala.')
    }
  }

  function leaveOnline() {
    room.current?.close()
    room.current = null
    setOnline(null)
    setScreen('home')
    setRoomError('')
    resetSelection()
  }

  if (!game || !active) return (
    <main className="start-screen">
      {storageError && <div className="storage-warning" role="alert">{storageError}</div>}
      <div className="start-glow" />
      <div className="start-content">
        <div className="brand-mark"><Flame size={25} fill="currentColor" /></div>
        <div className="eyebrow">UN JUEGO DE ESTRATEGIA Y SUPERVIVENCIA</div>
        <h1>FIRE <span>TOWER</span></h1>
        <p>El bosque está ardiendo. Protegé tu torre,<br className="hidden sm:block" /> dominá el viento y sobreviví al fuego.</p>
        {isOnline && online ? <div className="start-card">
          <div className="section-kicker">SALA ONLINE · {online.role === 'host' ? 'ANFITRIÓN' : 'INVITADO'}</div>
          <h2>{online.status === 'waiting' ? 'Esperando al invitado' : online.status === 'connecting' ? 'Conectando...' : 'Conexión finalizada'}</h2>
          {online.role === 'host' && <><p>Compartí este código con el otro jugador:</p><div className="room-code">{online.code}</div>
            <button className="small-button mt-3" onClick={async () => {
              try { await navigator.clipboard.writeText(online.code); setRoomError('Código copiado.') }
              catch { setRoomError('No se pudo copiar. Seleccioná el código y copialo manualmente.') }
            }}>Copiar código</button></>}
          {online.error && <div className="error-box" role="alert">{online.error}</div>}
          {roomError && <p role="status">{roomError}</p>}
          <button className="secondary-button w-full mt-5" onClick={leaveOnline}>Volver al inicio</button>
        </div> : <><div className="start-card">
          <div className="flex items-center justify-between"><div><div className="section-kicker">NUEVA PARTIDA</div><h2>Reuní a tus guardianes</h2></div><Trees className="text-[#8c967f]" size={23} /></div>
          <p>Jugá en el mismo dispositivo, por turnos.</p>
          <div className="mt-6 mb-2 text-xs font-bold tracking-wider text-[#a6ae9b]">CANTIDAD DE JUGADORES</div>
          <div className="grid grid-cols-3 gap-2">
            {[2, 3, 4].map((n) => <button key={n} className={`player-count ${playerCount === n ? 'selected' : ''}`} onClick={() => setPlayerCount(n)}><strong>{n}</strong><span>jugadores</span></button>)}
          </div>
          <div className="mt-5 mb-2 text-xs font-bold tracking-wider text-[#a6ae9b]">TIPO DE JUGADOR</div>
          <div className="player-types">{playerTypes.slice(0, playerCount).map((type, index) =>
            <label key={index}>Jugador {index + 1}
              <select value={type} onChange={(event) => {
                const next = event.target.value
                if (next === 'human' || next === 'bot') setPlayerTypes((previous) => previous.map((value, i) => i === index ? next : value))
              }}>
                <option value="human">Humano</option><option value="bot">Bot</option>
              </select>
            </label>)}</div>
          <button className="primary-button mt-5 w-full" onClick={start}>Comenzar partida <ChevronRight size={17} /></button>
          {saved && <button className="secondary-button mt-2 w-full" onClick={() => { setScreen('local'); setCover(saved.game.result === 'playing' && !saved.botPlayerIds?.includes(saved.game.activePlayerId)) }}>Continuar partida local</button>}
        </div>
        <div className="start-card online-card"><div className="section-kicker">DOS DISPOSITIVOS</div><h2>Jugar online</h2><p>Creá una sala y compartí el código, o ingresá el código de un anfitrión.</p>
          <button className="primary-button mt-4 w-full" onClick={() => connectOnline('host')}>Crear sala online</button>
          <label htmlFor="room-code" className="room-label">CÓDIGO DE SALA</label>
          <div className="room-input-row"><input id="room-code" value={roomCode} onChange={(event) => setRoomCode(event.target.value)} placeholder="firetower-..." autoComplete="off" spellCheck={false} /><button className="secondary-button" onClick={() => connectOnline('guest')}>Unirse a sala</button></div>
          {roomError && <div className="error-box" role="alert">{roomError}</div>}
        </div></>}
        <div className="start-footer"><span>ESTRATEGIA</span><i /> <span>SUPERVIVENCIA</span><i /> <span>2–4 JUGADORES</span></div>
      </div>
    </main>
  )

  return (
    <main className="app-shell" onKeyDown={(event) => {
      if (event.key.toLowerCase() === 'r' && !event.repeat && !cover && pattern) {
        event.preventDefault()
        rotate()
      }
    }}>
      {storageError && <div className="storage-warning" role="alert">{storageError}</div>}
      <header className="topbar">
        <div className="flex items-center gap-3"><div className="top-logo"><Flame size={18} fill="currentColor" /></div><div><div className="top-title">FIRE TOWER</div><div className="top-subtitle">EL BOSQUE ESTÁ EN LLAMAS</div></div></div>
        <div className="top-right"><span className="local-label"><span className="live-dot" /> PARTIDA {isOnline ? 'ONLINE' : 'LOCAL'}</span><span className="top-divider" /> {isOnline ? <button className="help-button" onClick={leaveOnline}>Salir de sala</button> : <><button className="help-button" onClick={() => { setScreen('home'); resetSelection() }}>Jugar online</button><span className="top-divider" /><button className="help-button" onClick={() => newGameScreen(true)}>Nueva partida</button></>}<span className="top-divider" /><button className="help-button" onClick={() => setShowRules(!showRules)}><CircleHelp size={17} /><span>Cómo jugar</span></button></div>
      </header>
      {showRules && <div className="rules-banner"><strong>Cómo jugar:</strong> avanzá el fuego en dirección del viento, luego jugá una carta o descartá. Tu carta personal es una acción gratuita. Seleccioná una carta para ver sus instrucciones; las casillas punteadas indican posibles destinos. {isOnline ? 'Esperá al otro jugador cuando termine tu turno.' : 'Pasá el dispositivo al terminar cada turno.'} <button onClick={() => setShowRules(false)}>Cerrar</button></div>}
      <div className="game-layout">
        <aside className="players-panel">
          <div className="section-kicker">LOS GUARDIANES</div>
          <h2>Jugadores</h2>
          <div className="player-roster">{game.players.map((p) => {
            const count = isOnline ? online?.snapshot?.game.players.find((player) => player.id === p.id)?.handCount : p.hand.length
            return <div key={p.id} className={`roster-player ${p.id === game.activePlayerId ? 'roster-active' : ''}`}>
              <span className={`roster-tower avatar-${p.towerId}`}><TowerIcon towerId={p.towerId} /></span>
              <span className="roster-details"><strong>{p.name}{!isOnline && saved?.botPlayerIds?.includes(p.id) ? ' · Bot' : ''}</strong>
                <small>Torre {colors[p.towerId]} · {p.status === 'shadow' ? 'Shadow' : 'En pie'}</small>
                <small>{count ?? 0} / {p.handLimit} cartas</small></span>
              {p.id === game.activePlayerId && <span className="roster-indicator" aria-label="Turno actual" />}
            </div>
          })}</div>
          {isOnline && online && <div className="room-panel"><div className="section-kicker">CÓDIGO DE SALA</div><div className="room-code">{online.code}</div></div>}
          <div className="roster-note"><Trees size={15} /> Protegé tu torre. Sobreviví al bosque.</div>
        </aside>
        <section className="game-main">
          <div className="board-heading">
            <div><div className="section-kicker">EL BOSQUE · TABLERO DE JUEGO</div><h1>Que no llegue a tu torre<span className="orange">.</span></h1></div>
            <div className="board-count"><Flame size={14} /> {game.board.flat().filter((c) => c.state === 'fire').length} <span>FOCOS ACTIVOS</span></div>
          </div>
          <div className="board-frame">
            <div className="board-topline"><span>ÁREA DE INCENDIO</span><span>16 × 16</span></div>
            <div className="board" role="grid" aria-label="Tablero de Fire Tower" onMouseLeave={() => setHover(null)}>
              {game.board.flat().map((cell) => {
                const p = cell.position
                const highlighted = preview?.points.some((v) => samePosition(v, p))
                const selected = points.some((v) => samePosition(v, p))
                const hint = cellHint(p)
                const nearFire = cell.state !== 'fire' && cell.state !== 'eternal_flame' &&
                  neighbors(p).some((n) => isFire(cellAt(game.board, n)))
                const zoneTop = p.row < 3 ? 0 : 13
                const zoneLeft = p.col < 3 ? 0 : 13
                const waterMark = (mode === 'bucket' || (mode === 'card' && card?.effect.kind === 'extinguish')) &&
                  (selected || (highlighted && preview?.valid))
                return <button key={`${p.row}-${p.col}`} type="button" role="gridcell"
                  aria-label={`Fila ${p.row + 1}, columna ${p.col + 1}: ${cell.towerTarget ? `torre ${colors[cell.towerTarget]}, ` : ''}${cell.state === 'eternal_flame' ? 'llama eterna' : cell.state === 'fire' ? 'fuego' : cell.state === 'firebreak' ? 'cortafuego' : 'vacía'}${hint ? ', jugada posible' : ''}`}
                  title={`Fila ${p.row + 1}, columna ${p.col + 1}`}
                  onMouseEnter={() => setHover(p)} onFocus={() => setHover(p)} onClick={() => clickCell(p)}
                  className={`board-cell ${cell.towerArea ? `area-${cell.towerArea} ${p.row === zoneTop ? 'zone-top' : ''} ${p.row === zoneTop + 2 ? 'zone-bottom' : ''} ${p.col === zoneLeft ? 'zone-left' : ''} ${p.col === zoneLeft + 2 ? 'zone-right' : ''}` : ''} ${cell.state === 'eternal_flame' ? 'eternal' : ''} ${cell.state === 'fire' ? 'burning' : ''} ${nearFire ? 'near-fire' : ''} ${cell.towerTarget ? 'tower-target' : ''} ${hint ? 'hint' : ''} ${highlighted ? preview?.valid ? 'preview-valid' : 'preview-invalid' : ''} ${selected ? 'cell-selected' : ''}`}>
                  {cell.towerTarget && <span className="tower-icon"><TowerIcon towerId={cell.towerTarget} /></span>}
                  {cell.state === 'fire' && <span className="fire-gem"><Flame size={15} fill="currentColor" /></span>}
                  {cell.state === 'firebreak' && <span className="firebreak-token"><Shield size={12} fill="currentColor" /></span>}
                  {waterMark && <span className="water-token" aria-hidden="true"><Droplets size={12} /></span>}
                </button>
              })}
              {TOWERS.map((tower) => <span key={tower.id} className={`tower-label label-${tower.id}`} aria-hidden="true">Torre {colors[tower.id]}</span>)}
              <EternalBlaze />
            </div>
            <div className="board-legend">
              <span><i className="legend-fire" /> Fuego</span><span><i className="legend-eternal" /> Llama eterna</span><span><i className="legend-break" /> Cortafuego</span><span><i className="legend-water" /> Agua seleccionada</span><span><i className="legend-hint" /> Jugada posible</span>
            </div>
          </div>
        </section>
        <aside className="sidebar">
          <div className="wind-panel">
            <div><div className="section-kicker">DIRECCIÓN DEL VIENTO</div><div className="wind-title">{directionName[game.wind]}</div><p>El fuego sigue su curso.</p></div>
            <div className="compass" aria-label={`Viento ${directionName[game.wind]}`}><span className="compass-n">N</span><span className="compass-e">E</span><span className="compass-s">S</span><span className="compass-w">O</span><ArrowUp className="compass-needle" style={{ transform: `rotate(${windAngles[game.wind]}deg)` }} size={34} strokeWidth={2.3} /></div>
          </div>
          <section className="turn-card">
            <div className="flex items-center justify-between"><div className="section-kicker">TURNO ACTUAL</div><span className="turn-badge"><span className="live-dot" /> EN JUEGO</span></div>
            <div className="player-line"><div className={`player-avatar avatar-${active.towerId}`}><Trees size={23} /></div><div><h2>{active.name}{botTurn ? ' (Bot)' : ''} <span>· {colors[active.towerId]}</span></h2><p>Torre {towerNames[active.towerId]}</p></div></div>
            <div className="phase-box"><div className="phase-icon">{game.phase === 'wind_advance' ? <Wind size={19} /> : <Swords size={19} />}</div><div><strong>{phaseLabel}</strong><p>{botTurn ? 'El bot está pensando...' : isOnline && !myTurn ? online?.status !== 'connected' ? 'La conexión se interrumpió.' : online.pending ? 'Enviando jugada al anfitrión...' : `Esperando a ${active.name}.` : instruction}</p></div></div>
            {error && <div className="error-box" role="alert">{error}</div>}
            {isOnline && online?.error && <div className="error-box" role="alert">{online.error}</div>}
            {myTurn && game.phase === 'wind_advance' && !windCells.length && !mode && <button className="secondary-button w-full mt-3" onClick={() => perform({ type: 'wind_advance' }, 'omitió el viento: no hay movimientos legales.')}>Omitir avance bloqueado</button>}
            {myTurn && game.phase === 'shadow_action' && !game.shadowDirections.length && <button className="primary-button w-full mt-3" onClick={() => perform({ type: 'shadow_roll' }, 'tiró el dado de Shadow.')}>Tirar el dado <Sparkles size={16} /></button>}
            {myTurn && game.phase === 'shadow_action' && game.shadowDirections[0] === 'N' && !game.board.flat().some((c) => c.state === 'empty' && !c.burnedTower && neighbors(c.position).some((n) => isFire(cellAt(game.board, n)))) && <button className="secondary-button w-full mt-3" onClick={() => perform({ type: 'shadow_north' }, 'omitió la gema bloqueada.')}>Omitir gema bloqueada</button>}
            {myTurn && game.phase === 'shadow_action' && game.shadowDirections[0] === 'W' && <div className="direction-buttons">{(['N', 'E', 'S', 'W'] as const).map((d) => <button key={d} onClick={() => perform({ type: 'shadow_west', wind: d }, `cambió el viento a ${directionName[d]}.`)}>{directionName[d]}</button>)}</div>}
            {myTurn && game.phase === 'shadow_east' && !windDestinations(game.board, game.shadowDirections[0]).length && <button className="secondary-button w-full mt-3" onClick={() => perform({ type: 'shadow_east_step', position: null }, 'omitió una gema bloqueada.')}>Omitir gema bloqueada</button>}
            {myTurn && game.phase === 'shadow_south' && <button className="text-button mt-3" onClick={() => perform({ type: 'shadow_south_skip' }, 'descartó las cartas sin jugadas posibles.')}>No hay cartas jugables</button>}
          </section>

          {myTurn && (game.phase === 'main_action' || game.phase === 'wind_advance') && active.status === 'active' && <section className="personal-card">
            <div className="personal-icon"><Droplets size={18} /></div><div className="personal-copy"><strong>{active.personalCard === 'bucket' ? 'Bucket' : 'Reckless Abandon'}</strong><span>ACCIÓN GRATUITA</span><p>{active.personalCard === 'bucket' ? 'Apagá fuego en tu torre.' : 'Descartá 3 cartas para colocar 2 gemas.'}</p></div>
            <button onClick={() => toggleMode(active.personalCard === 'bucket' ? 'bucket' : 'reckless')}>Usar</button>
          </section>}

          <section className="log-section"><div className="flex items-center justify-between"><div><div className="section-kicker">LO QUE PASÓ</div><h2>Registro de partida</h2></div><Clock3 size={17} className="text-[#b8a47c]" /></div><div className="log-list" aria-live="polite">{logs.map((entry) => <div className="log-entry" key={entry.id}><span className="log-dot" /><div><p>{entry.text}</p>{entry.detail && <small>{entry.detail}</small>}</div></div>)}</div></section>
          <div className="deck-count"><span><Layers2 size={15} /> MAZO <strong>{isOnline ? online?.snapshot?.game.deckCount : game.deck.length}</strong></span><span>DESCARTE <strong>{isOnline ? online?.snapshot?.game.discardCount : game.discardPile.length}</strong></span></div>
        </aside>
          <section className="hand-section">
            <div className="hand-heading"><div><div className="section-kicker">{botTurn ? 'TURNO DE LA COMPUTADORA' : isOnline && ownPlayer ? `SOS ${ownPlayer.name.toUpperCase()} · TORRE ${colors[ownPlayer.towerId].toUpperCase()}` : 'TUS RECURSOS'}</div><h2>{botTurn ? 'Mano oculta' : game.phase === 'shadow_south' && myTurn ? 'Cartas de Shadow' : 'Tu mano'} <span>{hand.length}{game.phase !== 'shadow_south' || (!myTurn && !botTurn) ? ` / ${ownPlayer?.handLimit ?? 0}` : ''}</span></h2></div>
              {myTurn && game.phase === 'main_action' && <button className="discard-link" onClick={() => toggleMode('discard')}><Trash2 size={14} /> Descartar</button>}</div>
            <div className="hand-list">
              {botTurn ? Array.from({ length: hand.length }, (_, index) => <span key={index} className="hand-card card-back" aria-label="Carta oculta"><Flame size={25} /></span>) : hand.map((c) => <button key={c.id} onClick={() => selectCard(c)} disabled={!myTurn} className={`hand-card card-${c.category} ${cardId === c.id || cardIds.includes(c.id) ? 'hand-selected' : ''}`} aria-pressed={cardId === c.id || cardIds.includes(c.id)}>
                <span className="card-topline"><span>{categoryNames[c.category]}</span>{c.category === 'fire' ? <Flame size={15} /> : c.category === 'water' ? <Droplets size={15} /> : c.category === 'wind' ? <Wind size={15} /> : <Shield size={15} />}</span>
                <span className="card-name">{c.name}</span>
                <CardDiagram card={c} selected={cardId === c.id} patternIndex={patternIndex} rotation={rotation} mirror={mirror} />
                <span className="card-effect">{describeCard(c)}</span>
              </button>)}
              {!hand.length && <p className="muted text-sm">{botTurn ? 'El bot no tiene cartas.' : 'No tenés cartas en la mano.'}</p>}
            </div>
            {myTurn && game.phase === 'main_action' && !hand.length && <button className="secondary-button w-full mt-3" onClick={() => perform({ type: 'discard', cardIds: [] }, 'intentó reponer su mano.')}>Reponer mano</button>}
            {mode === 'card' && card && <div className="card-controls">
              {pattern && <div className="flex flex-wrap gap-2"><button className="small-button" onClick={rotate} disabled={pattern.rotations.length < 2}><RotateCw size={14} /> Rotar {rotation}° <kbd>R</kbd></button>{pattern.mirror && <button className="small-button" onClick={() => setMirror(!mirror)}>Espejar {mirror ? '✓' : ''}</button>}</div>}
              {card.effect.kind === 'place_firebreak' && card.effect.patterns.length > 1 && <div className="flex gap-2 mt-2">{card.effect.patterns.map((p, i) => <button className={`small-button ${patternIndex === i ? 'active' : ''}`} key={i} onClick={() => { setPatternIndex(i); setRotation(0) }}>{p.offsets.length} fichas</button>)}</div>}
              {card.effect.kind === 'wind_die' && <button className="primary-button w-full" onClick={() => playCard({ kind: 'wind' })}>Tirar el dado <Sparkles size={15} /></button>}
              {card.effect.kind === 'wind_shift' && !windDestinations(game.board, card.effect.direction).length && <button className="secondary-button w-full" onClick={() => playCard({ kind: 'wind' })}>Cambiar viento sin avance</button>}
              {card.effect.kind === 'reforest_deforest' && <div className="flex gap-2"><button className="small-button" onClick={() => setMode('reforest-place')}>Colocar 1</button><button className="small-button" onClick={() => setMode('reforest-remove')}>Quitar hasta 2</button></div>}
            </div>}
          </section>

          {mode && <div className="selection-bar"><span>{mode === 'discard' ? `${cardIds.length} cartas seleccionadas` : mode === 'reckless' ? `${cardIds.length}/3 cartas · ${points.length}/2 gemas` : mode === 'card' && card?.effect.kind !== 'extinguish' ? 'Carta seleccionada' : `${points.length} casillas seleccionadas`}</span><div className="flex gap-2"><button className="text-button" onClick={resetSelection}>Cancelar</button>{(mode === 'discard' || mode === 'bucket' || mode === 'reckless' || mode === 'reforest-remove' || (mode === 'card' && card?.effect.kind === 'extinguish' && card.effect.selection.kind === 'any')) && <button className="confirm-button" onClick={confirmSelection}><Check size={14} /> Confirmar</button>}</div></div>}
      </div>
      {!isOnline && cover && game.result === 'playing' && <div className="overlay"><div className="modal-card"><div className="modal-icon"><Hand size={25} /></div><div className="section-kicker">SIGUIENTE TURNO</div><h2>Pasá el dispositivo</h2><p>Es el turno de <strong>{active.name}</strong>, torre {colors[active.towerId]}. Cuando estés listo, revelá tu mano.</p><button className="primary-button w-full mt-6" onClick={() => setCover(false)}>Estoy listo <ChevronRight size={17} /></button></div></div>}
      {game.result !== 'playing' && <div className="overlay"><div className="modal-card"><div className="modal-icon"><Flame size={25} /></div><div className="section-kicker">FIN DE LA PARTIDA</div><h2>{game.result === 'draw' ? '¡Es un empate!' : '¡Tenemos un ganador!'}</h2><p>{game.result === 'draw' ? 'Todas las torres cayeron ante el fuego.' : `${game.players.find((p) => p.id === game.winnerId)?.name} protegió su torre y sobrevivió al incendio.`}</p><button className="primary-button w-full mt-6" onClick={() => isOnline ? leaveOnline() : newGameScreen(false)}>{isOnline ? 'Salir de sala' : 'Nueva partida'} <ChevronRight size={17} /></button></div></div>}
    </main>
  )
}

export default App
