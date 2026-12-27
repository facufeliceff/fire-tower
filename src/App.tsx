import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowUp, Check, ChevronRight, CircleHelp, Clock3, Droplets, Flame, Hand, RotateCw, Shield, Sparkles, Swords, Trash2, Trees, Volume2, VolumeX, Wind } from 'lucide-react'
import type { CardMove, GameAction } from './engine/gameEngine.ts'
import { chooseBotAction } from './engine/bot.ts'
import type { Board, Card, GameState, Position, TowerId, WindDirection } from './engine/types.ts'
import { cellAt, InvalidMoveError, isFire, neighbors, rotatePattern, validateFire, validateFirebreaks, windDestinations } from './engine/validators.ts'
import type { Rotation } from './engine/validators.ts'
import { actionLog, cardPattern, describeCard, directionName, legalizeBotAction, moveAt, newGame, normalizeInactiveTowers, previewCard, runAction, samePosition } from './ui/game.ts'
import { boardChanges } from './ui/boardAnimation.ts'
import type { BoardChange } from './ui/boardAnimation.ts'
import { clearGame, loadGame, saveGame } from './ui/storage.ts'
import type { LogEntry, SavedGame } from './ui/storage.ts'
import { OnlineRoom } from './ui/online.ts'
import type { OnlineState } from './ui/online.ts'
import { CARD_ARTWORK, TOWER_ARTWORK } from './ui/artwork.ts'
import { soundEvents } from './ui/soundEvents.ts'
import { SoundEffects } from './utils/soundEffects.ts'
import './App.css'

type Mode = 'card' | 'discard' | 'bucket' | 'reckless' | 'reforest-place' | 'reforest-remove' | null
const colors: Record<TowerId, string> = { northwest: 'Azul', northeast: 'Verde', southwest: 'Roja', southeast: 'Amarilla' }
const windAngles: Record<WindDirection, number> = { N: 0, E: 90, S: 180, W: 270 }
const categoryNames = { fire: 'Fuego', water: 'Agua', firebreak: 'Cortafuego', wind: 'Viento', event: 'Evento' }
const BOT_THINK_MS = 1300
const SPOTLIGHT_BOT_MS = 2800
const SPOTLIGHT_HUMAN_MS = 1800
const BOARD_ANIMATION_MS = 600
const FIRE_GEM_IMAGE = `${import.meta.env.BASE_URL}assets/gema-fuego.png`
const FIREBREAK_IMAGE = `${import.meta.env.BASE_URL}assets/cortafuego.png`
const WATER_IMAGE = `${import.meta.env.BASE_URL}assets/agua.png`
const COMPASS_BASE_IMAGE = `${import.meta.env.BASE_URL}assets/brujula-base.png`
const COMPASS_NEEDLE_IMAGE = `${import.meta.env.BASE_URL}assets/brujula-aguja.png`
const WIND_VIDEO = `${import.meta.env.BASE_URL}assets/viento.mp4`
const COVER_IMAGE = `${import.meta.env.BASE_URL}assets/portada.jpg`
const LOCAL_COVER_IMAGE = `${import.meta.env.BASE_URL}assets/portada-local.jpg`
const ONLINE_COVER_IMAGE = `${import.meta.env.BASE_URL}assets/partida-remota.jpg`
const CATEGORY_ARTWORK: Partial<Record<Card['category'], string>> = {
  fire: `${import.meta.env.BASE_URL}assets/carta-fuego.jpg`,
  water: `${import.meta.env.BASE_URL}assets/carta-agua.jpg`,
  firebreak: `${import.meta.env.BASE_URL}assets/carta-cortafuego.jpg`,
  wind: `${import.meta.env.BASE_URL}assets/carta-viento.jpg`,
}
const CARD_BACK_IMAGE = `${import.meta.env.BASE_URL}assets/carta-dorso.png`
const BOARD_TOWER_IMAGES: Record<TowerId, string> = {
  northwest: `${import.meta.env.BASE_URL}assets/torre-azul.png`,
  northeast: `${import.meta.env.BASE_URL}assets/torre-verde.png`,
  southwest: `${import.meta.env.BASE_URL}assets/torre-roja.png`,
  southeast: `${import.meta.env.BASE_URL}assets/torre-amarilla.png`,
}
const BURNED_TOWER_IMAGE = `${import.meta.env.BASE_URL}assets/torre-quemada.png`

type Spotlight = {
  action: GameAction; description: string; playerName: string; towerId: TowerId; bot: boolean
  card?: Card; patternIndex: number; rotation: Rotation; mirror: boolean
}
type BoardAnimation = {
  beforeGame: GameState; beforeLogs: LogEntry[]; beforeOnline: OnlineState | null
  board: Board; changes: BoardChange[]; coverNext: boolean
}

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

function CardDiagram({ card, selected, patternIndex, rotation, mirror }: {
  card: Card; selected: boolean; patternIndex: number; rotation: Rotation; mirror: boolean
}) {
  const pattern = cardPattern(card, selected ? patternIndex : 0)
  const image = CARD_ARTWORK[card.id] ?? CATEGORY_ARTWORK[card.category]
  if (card.effect.kind === 'wind_shift') {
    const angle = windAngles[card.effect.direction]
    return <span className={`card-diagram card-wind-direction wind-direction-${card.effect.direction}`} data-card-id={card.id} aria-label={`Viento hacia ${directionName[card.effect.direction]}`} role="img">
      {image && <img className="card-artwork" src={image} alt="" />}
      <span className="wind-direction-lines" aria-hidden="true"><i /><i /><i /></span>
      <ArrowUp className="wind-direction-arrow" style={{ transform: `rotate(${angle}deg)` }} size={36} />
      <b>{directionName[card.effect.direction]}</b>
    </span>
  }
  if (!pattern) {
    const Icon = card.category === 'fire' ? Flame : card.category === 'water' ? Droplets : card.category === 'wind' ? Wind : Shield
    return <span className="card-diagram card-diagram-symbol" data-card-id={card.id} aria-hidden="true">{image && <img className="card-artwork" src={image} alt="" />}<Icon size={28} /></span>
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
    const saved = loadGame(window.localStorage)
    if (saved) saved.game = normalizeInactiveTowers(saved.game)
    return { saved, error: '' }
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
  const [screen, setScreen] = useState<'cover' | 'home' | 'local' | 'online'>('cover')
  const [homeSection, setHomeSection] = useState<'local' | 'online'>('local')
  const [showCoverRules, setShowCoverRules] = useState(false)
  const [online, setOnline] = useState<OnlineState | null>(null)
  const latestOnline = useRef<OnlineState | null>(null)
  const [roomCode, setRoomCode] = useState('')
  const [roomError, setRoomError] = useState('')
  const room = useRef<OnlineRoom | null>(null)
  const windVideo = useRef<HTMLVideoElement | null>(null)
  const overlappingWindVideo = useRef<HTMLVideoElement | null>(null)
  const [storageError, setStorageError] = useState(initial.error)
  const [muted, setMuted] = useState(false)
  const [audioError, setAudioError] = useState('')
  const sound = useRef<SoundEffects | null>(null)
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
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null)
  const [boardAnimation, setBoardAnimation] = useState<BoardAnimation | null>(null)
  const [handExpanded, setHandExpanded] = useState(false)
  const [deckDetail, setDeckDetail] = useState<'draw' | 'discard' | null>(null)

  useEffect(() => () => { room.current?.close() }, [])

  useEffect(() => {
    const effects = new SoundEffects(setAudioError)
    sound.current = effects
    const unlock = () => { void effects.initialize() }
    window.addEventListener('pointerdown', unlock, { capture: true })
    window.addEventListener('keydown', unlock, { capture: true })
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true })
      window.removeEventListener('keydown', unlock, { capture: true })
      sound.current = null
      void effects.close()
    }
  }, [])

  const isOnline = screen === 'online'
  const displayedOnline = boardAnimation?.beforeOnline ?? online
  const game = boardAnimation?.beforeGame ?? (isOnline ? online?.snapshot?.game ?? null : screen === 'local' ? saved?.game ?? null : null)
  const logs = boardAnimation?.beforeLogs ?? (isOnline ? online?.snapshot?.logs ?? [] : saved?.logs ?? [])
  const active = game?.players.find((p) => p.id === game.activePlayerId)
  const botTurn = screen === 'local' && !!active && !!saved?.botPlayerIds?.includes(active.id)
  const ownPlayer = isOnline ? game?.players.find((p) => p.id === online?.playerId) : active
  const myTurn = !botTurn && !spotlight && !boardAnimation && (!isOnline || (online?.status === 'connected' && !online.pending && game?.activePlayerId === online.playerId))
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
    setSpotlight(null)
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
    setBoardAnimation(null)
    setHomeSection('local')
    setScreen('home')
    setStorageError('')
    resetSelection()
    setCover(false)
    setShowRules(false)
  }

  function start(count: number, types: ('human' | 'bot')[]) {
    if (saved && !window.confirm('Ya hay una partida local guardada. ¿Reemplazarla?')) return
    const initial = newGame(count)
    const botPlayerIds = initial.players.filter((_, index) => types[index] === 'bot').map((p) => p.id)
    commit({ game: initial, botPlayerIds, logs: [{ id: 0, text: `Comienza una partida de ${count} jugadores.`, detail: `Viento inicial: ${directionName[initial.wind]}.` }] })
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
      const entry = actionLog(game, action, result, (logs[0]?.id ?? -1) + 1, `${active.name}${botTurn ? ' (Bot)' : ''}`)
      if (action.type === 'wind_advance' && !action.position) entry.text = `${active.name}: ${description}`
      const changes = action.type === 'play_card' || action.type === 'shadow_south' || action.type === 'bucket' ? boardChanges(game.board, next.board) : []
      const coverNext = next.activePlayerId !== game.activePlayerId && next.result === 'playing' &&
        !saved?.botPlayerIds?.includes(next.activePlayerId)
      if (changes.length) setBoardAnimation({ beforeGame: game, beforeLogs: logs, beforeOnline: null, board: next.board, changes, coverNext })
      commit({ game: next, botPlayerIds: saved?.botPlayerIds, logs: [entry, ...logs] })
      sound.current?.playEvents(soundEvents(game, next, entry))
      resetSelection()
      if (!changes.length && next.activePlayerId !== game.activePlayerId && next.result === 'playing') setCover(coverNext)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo completar la jugada.')
    }
  }

  function announce(action: GameAction, description: string, view?: { patternIndex: number; rotation: Rotation; mirror: boolean }) {
    if (!game || !active) return
    const played = action.type === 'play_card' || action.type === 'shadow_south'
      ? [...game.shadowCards, ...active.hand].find((c) => c.id === action.cardId) : undefined
    if ((action.type === 'play_card' || action.type === 'shadow_south') && action.move.kind === 'wind') {
      const option = action.move.option
      if (option === 'place') {
        const point = action.move.position
        if (!point) throw new Error('Falta la casilla de la jugada de viento')
        description += ` Avanzará una gema en F${point.row + 1} C${point.col + 1}, sin cambiar el viento.`
      } else {
        description += option === 'change' ? ' Cambiará el viento.' : ' Tirará el dado.'
      }
    }
    setSpotlight({ action, description, card: played, playerName: active.name, towerId: active.towerId, bot: botTurn,
      patternIndex: view?.patternIndex ?? 0, rotation: view?.rotation ?? 0, mirror: view?.mirror ?? false })
  }

  const planBotTurn = useEffectEvent(() => {
    if (!game) return
    try {
      const choice = chooseBotAction(game)
      const action = legalizeBotAction(game, choice.action)
      let description = choice.description
      if (action.type === 'discard' && choice.action.type !== 'discard') {
        description = 'descartó una carta sin colocaciones defensivas útiles.'
      } else if (action.type === 'shadow_south_skip' && choice.action.type !== 'shadow_south_skip') {
        description = 'descartó las cartas de Shadow sin jugadas útiles.'
      } else if (action.type === 'shadow_south' && choice.action.type === 'shadow_south' &&
          action.cardId !== choice.action.cardId) {
        const card = game.shadowCards.find((entry) => entry.id === action.cardId)
        if (!card) throw new Error('Carta de Shadow inexistente')
        description = `jugó ${card.name} como Shadow.`
      }
      announce(action, description)
    } catch (caught) {
      setError(`No se pudo completar el turno del bot: ${caught instanceof Error ? caught.message : 'error desconocido.'}`)
    }
  })

  function resolveSpotlight() {
    if (!spotlight) return
    const { action, description } = spotlight
    setSpotlight(null)
    perform(action, description)
  }

  const resolveSpotlightTimed = useEffectEvent(() => resolveSpotlight())

  useEffect(() => {
    if (!botTurn || !game || game.result !== 'playing' || cover || spotlight || boardAnimation) return
    const timer = window.setTimeout(() => planBotTurn(), BOT_THINK_MS)
    return () => window.clearTimeout(timer)
  }, [botTurn, game, cover, spotlight, boardAnimation])

  useEffect(() => {
    if (!spotlight) return
    const timer = window.setTimeout(() => resolveSpotlightTimed(), spotlight.bot ? SPOTLIGHT_BOT_MS : SPOTLIGHT_HUMAN_MS)
    return () => window.clearTimeout(timer)
  }, [spotlight])

  useEffect(() => {
    if (!boardAnimation) return
    const timer = window.setTimeout(() => {
      if (boardAnimation.coverNext) setCover(true)
      setBoardAnimation(null)
    }, BOARD_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [boardAnimation])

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
    const view = { patternIndex, rotation, mirror }
    resetSelection()
    announce(action, `jugó ${card.name}.`, view)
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
            mode === 'card' && card?.effect.kind === 'wind_shift' ? 'Elegí una opción de viento o una casilla marcada.' :
              mode === 'card' && card ? describeCard(card) :
              game.phase === 'wind_advance' ? `Elegí una casilla marcada para avanzar hacia el ${directionName[game.wind]}.` :
                game.phase === 'main_action' ? 'Elegí una carta para jugar o descartá cartas de tu mano.' :
                  game.phase === 'shadow_east' ? `Colocá una gema hacia el ${directionName[game.shadowDirections[0]]}. Quedan ${game.shadowDirections.length} tiradas.` :
                    game.phase === 'shadow_south' ? 'Elegí una de las cartas robadas para jugar.' :
                      game.phase === 'shadow_action' && game.shadowDirections[0] === 'N' ? 'Colocá una gema adyacente al fuego.' :
                        game.phase === 'shadow_action' && game.shadowDirections[0] === 'W' ? 'Quitá un cortafuego o elegí una dirección de viento.' :
                          'Tirá el dado para resolver tu turno de Shadow.'
  const selectionCanConfirm = mode === 'discard' || mode === 'bucket' || mode === 'reckless' ||
    mode === 'reforest-remove' || (mode === 'card' && card?.effect.kind === 'extinguish' && card.effect.selection.kind === 'any')
  const selectionSummary = mode === 'discard' ? `${cardIds.length} cartas seleccionadas` :
    mode === 'reckless' ? `${cardIds.length}/3 cartas · ${points.length}/2 gemas` :
      mode === 'card' && card?.effect.kind !== 'extinguish' ? 'Carta seleccionada' :
        `${points.length} casillas seleccionadas`

  function connectOnline(role: 'host' | 'guest') {
    setRoomError('')
    try {
      room.current?.close()
      latestOnline.current = null
      setBoardAnimation(null)
      room.current = new OnlineRoom(role, roomCode, (next) => {
        const previous = latestOnline.current
        latestOnline.current = next
        const before = previous?.snapshot
        const after = next.snapshot
        if (before && after && after.revision > before.revision && after.logs[0]) {
          sound.current?.playEvents(soundEvents(before.game, after.game, after.logs[0]))
        }
        if (previous && before && after && after.revision > before.revision &&
            (after.logs[0]?.text.includes(': jugó ') || after.logs[0]?.text.includes(': usó Bucket'))) {
          const changes = boardChanges(before.game.board, after.game.board)
          if (changes.length) setBoardAnimation({ beforeGame: before.game, beforeLogs: before.logs, beforeOnline: previous, board: after.game.board, changes, coverNext: false })
        }
        setOnline(next)
      })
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
    latestOnline.current = null
    setOnline(null)
    setBoardAnimation(null)
    setHomeSection('online')
    setScreen('home')
    setRoomError('')
    resetSelection()
  }

  function returnToCover() {
    if (isOnline && !window.confirm('Volver a la portada cerrará la sala online y terminará la partida. ¿Querés continuar?')) return
    if (spotlight && !window.confirm('La jugada pendiente no se aplicará. ¿Querés volver a la portada?')) return
    room.current?.close()
    room.current = null
    latestOnline.current = null
    setOnline(null)
    setBoardAnimation(null)
    resetSelection()
    setCover(false)
    setShowRules(false)
    setShowCoverRules(false)
    setRoomError('')
    setScreen('cover')
  }

  if (screen === 'cover') return (
    <main className="cover-screen" style={{ backgroundImage: `radial-gradient(ellipse at center, #080a0b55, #070605a8), linear-gradient(#0b0a0977, #10090699), url("${COVER_IMAGE}")` }}>
      {storageError && <div className="storage-warning" role="alert">{storageError}</div>}
      <div className="cover-content">
        <div className="cover-eyebrow">UN JUEGO DE ESTRATEGIA Y SUPERVIVENCIA</div>
        <h1>FIRE <span>TOWER</span></h1>
        <p>El bosque está en llamas</p>
        <nav className="cover-menu" aria-label="Menú principal">
          <button onClick={() => { setHomeSection('local'); setScreen('home') }}>Partida Local</button>
          <button onClick={() => { setHomeSection('online'); setScreen('home') }}>Jugar Online</button>
          <button onClick={() => setShowCoverRules(true)}>Cómo jugar</button>
        </nav>
      </div>
      {showCoverRules && <div className="overlay cover-rules" role="dialog" aria-modal="true" aria-labelledby="cover-rules-title">
        <div className="modal-card cover-rules-card">
          <h2 id="cover-rules-title">Cómo jugar</h2>
          <p>Avanzá el fuego en dirección del viento, luego jugá una carta o descartá. Tu carta personal es una acción gratuita. Seleccioná una carta para ver sus instrucciones; las casillas punteadas indican posibles destinos. En la partida local, pasá el dispositivo al terminar cada turno.</p>
          <button className="primary-button w-full mt-5" onClick={() => setShowCoverRules(false)}>Cerrar</button>
        </div>
      </div>}
    </main>
  )

  if (!game || !active) return (
    <main className="start-screen" style={screen === 'home' || isOnline ? {
      backgroundImage: `linear-gradient(#0b0a0977, #10090699), url("${screen === 'home' && homeSection === 'local' ? LOCAL_COVER_IMAGE : ONLINE_COVER_IMAGE}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    } : undefined}>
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
        </div> : homeSection === 'local' ? <div className="start-card">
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
          <button className="primary-button mt-5 w-full" onClick={() => start(playerCount, playerTypes)}>Comenzar partida <ChevronRight size={17} /></button>
          {saved && <button className="secondary-button mt-2 w-full" onClick={() => { setScreen('local'); setCover(saved.game.result === 'playing' && !saved.botPlayerIds?.includes(saved.game.activePlayerId)) }}>Continuar partida local</button>}
        </div> : <div className="start-card online-card"><div className="section-kicker">DOS DISPOSITIVOS</div><h2>Jugar online</h2><p>Creá una sala y compartí el código, o ingresá el código de un anfitrión.</p>
          <button className="primary-button mt-4 w-full" onClick={() => connectOnline('host')}>Crear sala online</button>
          <label htmlFor="room-code" className="room-label">CÓDIGO DE SALA</label>
          <div className="room-input-row"><input id="room-code" value={roomCode} onChange={(event) => setRoomCode(event.target.value)} placeholder="firetower-..." autoComplete="off" spellCheck={false} /><button className="secondary-button" onClick={() => connectOnline('guest')}>Unirse a sala</button></div>
          {roomError && <div className="error-box" role="alert">{roomError}</div>}
        </div>}
        <button className="text-button mt-5" onClick={returnToCover}>Volver a la portada</button>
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
      <link rel="preload" as="image" href={FIREBREAK_IMAGE} />
      <link rel="preload" as="image" href={WATER_IMAGE} />
      {storageError && <div className="storage-warning" role="alert">{storageError}</div>}
      <header className="topbar">
        <div className="flex items-center gap-3"><div className="top-logo"><Flame size={18} fill="currentColor" /></div><div><div className="top-title">FIRE TOWER</div><div className="top-subtitle">EL BOSQUE ESTÁ EN LLAMAS</div></div></div>
        <div className="top-right"><span className="local-label"><span className="live-dot" /> PARTIDA {isOnline ? 'ONLINE' : 'LOCAL'}</span><span className="top-divider" /><button className="help-button sound-toggle" aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'} aria-pressed={muted} title={audioError || (muted ? 'Activar sonido' : 'Silenciar sonido')} onClick={() => { const next = !muted; sound.current?.setMuted(next); setMuted(next) }}>{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}<span>{muted ? 'Activar sonido' : 'Silenciar'}</span></button><span className="top-divider" /><button className="help-button" onClick={returnToCover}>Portada</button><span className="top-divider" /> {isOnline ? <button className="help-button" onClick={leaveOnline} disabled={!!boardAnimation}>Salir de sala</button> : <><button className="help-button" disabled={!!boardAnimation} onClick={() => { setHomeSection('online'); setScreen('home'); resetSelection() }}>Jugar online</button><span className="top-divider" /><button className="help-button" disabled={!!boardAnimation} onClick={() => newGameScreen(true)}>Nueva partida</button></>}<span className="top-divider" /><button className="help-button" onClick={() => setShowRules(!showRules)}><CircleHelp size={17} /><span>Cómo jugar</span></button></div>
      </header>
      {audioError && <div className="audio-warning" role="alert">{audioError}</div>}
      {showRules && <div className="rules-banner"><strong>Cómo jugar:</strong> avanzá el fuego en dirección del viento, luego jugá una carta o descartá. Tu carta personal es una acción gratuita. Seleccioná una carta para ver sus instrucciones; las casillas punteadas indican posibles destinos. {isOnline ? 'Esperá al otro jugador cuando termine tu turno.' : 'Pasá el dispositivo al terminar cada turno.'}
        <div className="rules-legend" aria-label="Leyenda del tablero">
          <span><i className="legend-fire" /> Fuego</span><span><i className="legend-eternal" /> Llama eterna</span><span><i className="legend-break" /> Cortafuego</span><span><i className="legend-water" /> Agua seleccionada</span><span><i className="legend-hint" /> Jugada posible</span>
        </div>
        <button onClick={() => setShowRules(false)}>Cerrar</button>
      </div>}
      <div className="game-layout">
        <div className="side-left">
        <aside className="players-panel">
          <h2>Jugadores</h2>
          <div className="player-roster">{game.players.map((p) => {
            const count = isOnline ? displayedOnline?.snapshot?.game.players.find((player) => player.id === p.id)?.handCount : p.hand.length
            return <div key={p.id} className={`roster-player ${p.id === game.activePlayerId ? 'roster-active' : ''}`}>
              <span className={`roster-tower avatar-${p.towerId}`}><TowerIcon towerId={p.towerId} /></span>
              <span className="roster-details"><strong>{p.name}{!isOnline && saved?.botPlayerIds?.includes(p.id) ? ' · Bot' : ''}</strong>
                <small>Torre {colors[p.towerId]} · {p.status === 'shadow' ? 'Shadow' : 'En pie'}</small>
                <small>{count ?? 0} / {p.handLimit} cartas</small></span>
              {p.id === game.activePlayerId && <span className="roster-indicator" aria-label="Turno actual" />}
            </div>
          })}</div>
          {isOnline && online && <div className="room-panel"><div className="section-kicker">CÓDIGO DE SALA</div><div className="room-code">{online.code}</div></div>}
        </aside>
          <div className="wind-panel">
          <div className="section-kicker">DIRECCIÓN DEL VIENTO</div>
            <div className="compass" role="img" aria-label={`Viento ${directionName[game.wind]}`}>
              <img className="compass-base" src={COMPASS_BASE_IMAGE} alt="" />
              <img className="compass-needle" src={COMPASS_NEEDLE_IMAGE} alt="" style={{ transform: `rotate(${windAngles[game.wind]}deg)` }} />
            </div>
          <div className="wind-title">{directionName[game.wind]}</div>
          </div>
          <section className="deck-panel" aria-label="Mazo y descarte">
            <button className="deck-pile" aria-pressed={deckDetail === 'draw'} onClick={() => setDeckDetail(deckDetail === 'draw' ? null : 'draw')}><span className="pile-stack pile-draw" style={{ backgroundImage: `url("${CARD_BACK_IMAGE}")` }}><strong className="pile-count">{isOnline ? displayedOnline?.snapshot?.game.deckCount : game.deck.length}</strong></span><span>MAZO</span></button>
            <button className="deck-pile" aria-pressed={deckDetail === 'discard'} onClick={() => setDeckDetail(deckDetail === 'discard' ? null : 'discard')}><span className="pile-stack pile-discard"><Trash2 size={18} /></span><span><span>DESCARTE</span><strong>{isOnline ? displayedOnline?.snapshot?.game.discardCount : game.discardPile.length}</strong></span></button>
            {deckDetail && <div className="deck-detail">{deckDetail === 'draw' ? 'El mazo se roba al completar la mano; no se puede inspeccionar.' : 'Las cartas usadas vuelven aquí y se reciclan cuando el mazo se agota.'}</div>}
          </section>
        </div>

        <section className="game-main">
          <div className="board-frame">
            <div className="board-topline"><span>ÁREA DE INCENDIO</span></div>
            <div className={`board wind-${game.wind}`} role="grid" aria-label="Tablero de Fire Tower" onMouseLeave={() => setHover(null)}>
              {(boardAnimation?.board ?? game.board).flat().map((cell) => {
                const p = cell.position
                const change = boardAnimation?.changes.find((entry) => samePosition(entry.position, p))
                const highlighted = preview?.points.some((v) => samePosition(v, p))
                const selected = points.some((v) => samePosition(v, p))
                const hint = cellHint(p)
                const nearFire = cell.state !== 'fire' && cell.state !== 'eternal_flame' &&
                  neighbors(p).some((n) => isFire(cellAt(boardAnimation?.board ?? game.board, n)))
                const zoneTop = p.row < 3 ? 0 : 13
                const zoneLeft = p.col < 3 ? 0 : 13
                const waterMark = (mode === 'bucket' || (mode === 'card' && card?.effect.kind === 'extinguish')) &&
                  (selected || (highlighted && preview?.valid))
                return <button key={`${p.row}-${p.col}`} type="button" role="gridcell"
                  aria-label={`Fila ${p.row + 1}, columna ${p.col + 1}: ${cell.towerTarget ? `torre ${colors[cell.towerTarget]}${cell.burnedTower ? ' destruida' : ''}, ` : ''}${cell.state === 'eternal_flame' ? 'llama eterna' : cell.state === 'fire' ? 'fuego' : cell.state === 'firebreak' ? 'cortafuego' : 'vacía'}${hint ? ', jugada posible' : ''}`}
                  title={`Fila ${p.row + 1}, columna ${p.col + 1}`}
                  onMouseEnter={() => setHover(p)} onFocus={() => setHover(p)} onClick={() => clickCell(p)}
                  className={`board-cell ${cell.towerArea ? `area-${cell.towerArea} ${cell.towerArea === active.towerId ? 'active-tower-area' : ''} ${p.row === zoneTop ? 'zone-top' : ''} ${p.row === zoneTop + 2 ? 'zone-bottom' : ''} ${p.col === zoneLeft ? 'zone-left' : ''} ${p.col === zoneLeft + 2 ? 'zone-right' : ''}` : ''} ${cell.state === 'eternal_flame' ? 'eternal' : ''} ${cell.state === 'fire' ? 'burning' : ''} ${nearFire ? 'near-fire' : ''} ${cell.towerTarget ? 'tower-target' : ''} ${change ? 'cell-changing' : ''} ${hint ? 'hint' : ''} ${highlighted ? preview?.valid ? 'preview-valid' : 'preview-invalid' : ''} ${selected ? 'cell-selected' : ''}`}>
                  {cell.state === 'fire' && !cell.burnedTower && <span className="fire-gem"><img src={FIRE_GEM_IMAGE} alt="" /></span>}
                  {cell.state === 'firebreak' && <span className="firebreak-token"><img src={FIREBREAK_IMAGE} alt="" /></span>}
                  {waterMark && <span className="water-token" aria-hidden="true"><img src={WATER_IMAGE} alt="" /></span>}
                  {change && <span className={`token-change change-${change.after === 'fire' ? 'fire' : change.after === 'firebreak' ? 'firebreak' : change.before === 'fire' ? 'water' : 'firebreak'}`} aria-hidden="true">
                    {change.before === 'fire' && change.after !== 'fire' && <span className="fire-gem token-removed"><img src={FIRE_GEM_IMAGE} alt="" /></span>}
                    {change.before === 'firebreak' && change.after !== 'firebreak' && <span className="firebreak-token token-removed"><img src={FIREBREAK_IMAGE} alt="" /></span>}
                    {change.before === 'fire' && change.after === 'empty' && <img className="water-splash" src={WATER_IMAGE} alt="" />}
                  </span>}
                </button>
              })}
              {(boardAnimation?.board ?? game.board).flat().map((cell) => cell.towerTarget && <span key={cell.towerTarget} className={`tower-icon tower-${cell.towerTarget} ${cell.burnedTower ? 'tower-destroyed' : ''}`} aria-hidden="true">
                <img src={BOARD_TOWER_IMAGES[cell.towerTarget]} alt="" />
                <img className="tower-burned" src={BURNED_TOWER_IMAGE} alt="" />
              </span>)}
              <video ref={windVideo} className="wind-video" src={WIND_VIDEO} autoPlay muted loop playsInline aria-hidden="true"
                style={{ transform: `rotate(${windAngles[game.wind] - 90}deg)` }}
                onTimeUpdate={(event) => {
                  const video = event.currentTarget
                  const overlapping = overlappingWindVideo.current
                  if (!overlapping || overlapping.paused || overlapping.seeking || overlapping.readyState < 2 ||
                      !Number.isFinite(video.duration) || video.duration <= 0) return
                  const target = (video.currentTime + video.duration / 2) % video.duration
                  const difference = Math.abs(overlapping.currentTime - target)
                  if (Math.min(difference, video.duration - difference) > .4) overlapping.currentTime = target
                }}
                onError={() => setError('No se pudo reproducir la animación del viento.')} />
              <video ref={overlappingWindVideo} className="wind-video" src={WIND_VIDEO} autoPlay muted loop playsInline aria-hidden="true"
                style={{ transform: `rotate(${windAngles[game.wind] - 90}deg)` }}
                onLoadedMetadata={(event) => {
                  const video = event.currentTarget
                  if (Number.isFinite(video.duration) && video.duration > 0) {
                    video.currentTime = ((windVideo.current?.currentTime ?? 0) + video.duration / 2) % video.duration
                  } else {
                    setError('No se pudo sincronizar la animación del viento.')
                  }
                }}
                onError={() => setError('No se pudo reproducir la animación del viento.')} />
            </div>
            {mode && <div className="board-selection" aria-live="polite"><span>{selectionSummary}</span><div><button className="text-button" onClick={resetSelection}>Cancelar</button>{selectionCanConfirm && <button className="confirm-button" onClick={confirmSelection}><Check size={14} /> Confirmar</button>}</div></div>}
          </div>
          <section className={`hand-section ${handExpanded ? 'hand-expanded' : ''}`}
            onMouseEnter={() => setHandExpanded(true)}
            onMouseLeave={() => setHandExpanded(false)}>
            <div className="hand-heading"><div>{(botTurn || (isOnline && ownPlayer)) && <div className="section-kicker">{botTurn ? 'TURNO DE LA COMPUTADORA' : `SOS ${ownPlayer?.name.toUpperCase()} · TORRE ${ownPlayer ? colors[ownPlayer.towerId].toUpperCase() : ''}`}</div>}<h2>{botTurn ? 'Mano oculta' : game.phase === 'shadow_south' && myTurn ? 'Cartas de Shadow' : 'Tu mano'} <span>{hand.length}{game.phase !== 'shadow_south' || (!myTurn && !botTurn) ? ` / ${ownPlayer?.handLimit ?? 0}` : ''}</span></h2></div>
              {myTurn && game.phase === 'main_action' && <button className="discard-link" onClick={() => toggleMode('discard')}><Trash2 size={14} /> Descartar</button>}</div>
            <div className="hand-viewport"><div className="hand-list">
              {botTurn ? Array.from({ length: hand.length }, (_, index) => <span key={index} className="hand-card card-back" style={{ backgroundImage: `url("${CARD_BACK_IMAGE}")` }} aria-label="Carta oculta" />) : hand.map((c) => <button key={c.id} onClick={() => selectCard(c)} disabled={!myTurn} className={`hand-card card-${c.category} ${cardId === c.id || cardIds.includes(c.id) ? 'hand-selected' : ''} ${mode === 'discard' && cardIds.includes(c.id) ? 'hand-discard-selected' : ''}`} aria-pressed={cardId === c.id || cardIds.includes(c.id)}>
                {mode === 'discard' && cardIds.includes(c.id) && <span className="discard-badge"><Check size={10} /> Descartar</span>}
                <span className="card-topline"><span>{categoryNames[c.category]}</span>{c.category === 'fire' ? <Flame size={15} /> : c.category === 'water' ? <Droplets size={15} /> : c.category === 'wind' ? <Wind size={15} /> : <Shield size={15} />}</span>
                <span className="card-name">{c.name}</span>
                <CardDiagram card={c} selected={cardId === c.id} patternIndex={patternIndex} rotation={rotation} mirror={mirror} />
                <span className="card-effect">{describeCard(c)}</span>
              </button>)}
              {!hand.length && <p className="muted text-sm">{botTurn ? 'El bot no tiene cartas.' : 'No tenés cartas en la mano.'}</p>}
            </div></div>
            {myTurn && game.phase === 'main_action' && !hand.length && <button className="secondary-button w-full mt-3" onClick={() => perform({ type: 'discard', cardIds: [] }, 'intentó reponer su mano.')}>Reponer mano</button>}
          </section>
        </section>
        <aside className="sidebar">
          <section className="turn-banner" aria-label="Turno actual">
            <div className={`turn-emblem avatar-${active.towerId}`}><Trees size={19} /></div>
            <div className="turn-copy">
              <div className="section-kicker">{phaseLabel} · {active.name}{botTurn ? ' (Bot)' : ''}</div>
              <strong>{boardAnimation ? 'Resolviendo la jugada…' : botTurn ? 'El bot está pensando…' : isOnline && !myTurn ? `Esperando a ${active.name}` : instruction}</strong>
            </div>
            <span className="turn-badge"><span className="live-dot" /> {game.board.flat().filter((c) => c.state === 'fire').length} FOCOS</span>
          </section>
          {error && <div className="error-box board-error" role="alert">{error}</div>}
          {isOnline && online?.error && <div className="error-box board-error" role="alert">{online.error}</div>}
          <div className="turn-actions">
            {myTurn && game.phase === 'wind_advance' && !windCells.length && !mode && <button className="secondary-button" onClick={() => perform({ type: 'wind_advance' }, 'omitió el viento: no hay movimientos legales.')}>Omitir avance bloqueado</button>}
            {myTurn && game.phase === 'shadow_action' && !game.shadowDirections.length && <button className="primary-button" onClick={() => perform({ type: 'shadow_roll' }, 'tiró el dado de Shadow.')}>Tirar el dado <Sparkles size={15} /></button>}
            {myTurn && game.phase === 'shadow_action' && game.shadowDirections[0] === 'N' && !game.board.flat().some((c) => c.state === 'empty' && !c.burnedTower && neighbors(c.position).some((n) => isFire(cellAt(game.board, n)))) && <button className="secondary-button" onClick={() => perform({ type: 'shadow_north' }, 'omitió la gema bloqueada.')}>Omitir gema bloqueada</button>}
            {myTurn && game.phase === 'shadow_action' && game.shadowDirections[0] === 'W' && <div className="direction-buttons">{(['N', 'E', 'S', 'W'] as const).map((d) => <button key={d} onClick={() => perform({ type: 'shadow_west', wind: d }, `cambió el viento a ${directionName[d]}.`)}>{directionName[d]}</button>)}</div>}
            {myTurn && game.phase === 'shadow_east' && !windDestinations(game.board, game.shadowDirections[0]).length && <button className="secondary-button" onClick={() => perform({ type: 'shadow_east_step', position: null }, 'omitió una gema bloqueada.')}>Omitir gema bloqueada</button>}
            {myTurn && game.phase === 'shadow_south' && <button className="text-button" onClick={() => perform({ type: 'shadow_south_skip' }, 'descartó las cartas sin jugadas posibles.')}>No hay cartas jugables</button>}
          </div>
          {myTurn && (game.phase === 'main_action' || game.phase === 'wind_advance') && active.status === 'active' && <section className="personal-card">
            <div className="personal-icon"><Droplets size={18} /></div><div className="personal-copy"><strong>{active.personalCard === 'bucket' ? 'Bucket' : 'Reckless Abandon'}</strong><span>ACCIÓN GRATUITA</span><p>{active.personalCard === 'bucket' ? 'Apagá fuego en tu torre.' : 'Descartá 3 cartas para colocar 2 gemas.'}</p></div>
            <button onClick={() => toggleMode(active.personalCard === 'bucket' ? 'bucket' : 'reckless')}>Usar</button>
          </section>}
          <section className={`card-action-panel ${mode === 'card' && card ? 'has-card' : ''}`} aria-label="Acciones de carta">
            <div className="section-kicker">ACCIÓN DE CARTA</div>
            {mode === 'card' && card ? <>
              <div className="selected-card-name"><span className={`category-pip card-${card.category}`} /> <strong>{card.name}</strong></div>
              <p>{describeCard(card)}</p>
              {pattern && <div className="pattern-actions"><button className="small-button" onClick={rotate} disabled={pattern.rotations.length < 2}><RotateCw size={13} /> Rotar {rotation}°</button>{pattern.mirror && <button className="small-button" onClick={() => setMirror(!mirror)}>Espejar {mirror ? '✓' : ''}</button>}</div>}
              {card.effect.kind === 'place_firebreak' && card.effect.patterns.length > 1 && <div className="pattern-actions">{card.effect.patterns.map((p, i) => <button className={`small-button ${patternIndex === i ? 'active' : ''}`} key={i} onClick={() => { setPatternIndex(i); setRotation(0) }}>{p.offsets.length} fichas</button>)}</div>}
              {card.effect.kind === 'wind_shift' && <div className="pattern-actions">
                <button className="small-button" onClick={() => playCard({ kind: 'wind', option: 'change' })}>Cambiar al {directionName[card.effect.direction]}</button>
                <button className="small-button" onClick={() => playCard({ kind: 'wind', option: 'roll' })}>Tirar el dado <Sparkles size={14} /></button>
                <span>O elegí una casilla marcada para avanzar una gema sin cambiar el viento.</span>
              </div>}
              {card.effect.kind === 'wind_die' && <button className="primary-button w-full" onClick={() => playCard({ kind: 'wind', option: 'roll' })}>Tirar el dado <Sparkles size={14} /></button>}
              {card.effect.kind === 'reforest_deforest' && <div className="pattern-actions"><button className="small-button" onClick={() => setMode('reforest-place')}>Colocar 1</button><button className="small-button" onClick={() => setMode('reforest-remove')}>Quitar hasta 2</button></div>}
              <button className="discard-selected" onClick={() => perform({ type: 'discard', cardIds: [card.id] }, `descartó ${card.name} y repuso su mano.`)}><Trash2 size={13} /> Descartar {card.name}</button>
            </> : <p className="action-empty">Seleccioná una carta para ver rotaciones, opciones y costo.</p>}
          </section>
          <section className="log-section"><div className="flex items-center justify-between"><h2>Registro de partida</h2><Clock3 size={17} className="text-[#b8a47c]" /></div><div className="log-list" aria-live="polite">{logs.map((entry) => <div className="log-entry" key={entry.id}><span className="log-dot" /><div><p>{entry.text}</p>{entry.detail && <small>{entry.detail}</small>}</div></div>)}</div></section>
        </aside>

      </div>
      {spotlight && <div className={`overlay spotlight ${spotlight.bot ? 'spotlight-bot' : 'spotlight-human'}`} role="dialog" aria-live="assertive" aria-label="Jugada en curso" onClick={() => resolveSpotlight()}>
        <button className="overlay-home" onClick={(event) => { event.stopPropagation(); returnToCover() }}>Portada</button>
        <div className="spotlight-stage" key={`${spotlight.playerName}-${spotlight.description}`}>
          <div className="section-kicker">{spotlight.bot ? 'EL BOT JUEGA' : 'TU JUGADA'} · {spotlight.playerName.toUpperCase()} · TORRE {colors[spotlight.towerId].toUpperCase()}</div>
          {spotlight.card ? <div className={`hand-card spot-card card-${spotlight.card.category}`}>
            <span className="card-topline"><span>{categoryNames[spotlight.card.category]}</span>{spotlight.card.category === 'fire' ? <Flame size={20} /> : spotlight.card.category === 'water' ? <Droplets size={20} /> : spotlight.card.category === 'wind' ? <Wind size={20} /> : <Shield size={20} />}</span>
            <span className="card-name">{spotlight.card.name}</span>
            <CardDiagram card={spotlight.card} selected patternIndex={spotlight.patternIndex} rotation={spotlight.rotation} mirror={spotlight.mirror} />
            <span className="card-effect">{describeCard(spotlight.card)}</span>
          </div> : <div className="spot-action"><Swords size={34} /></div>}
          <div className="spot-caption"><strong>{spotlight.playerName}{spotlight.bot ? ' (Bot)' : ''} {spotlight.description}</strong>{spotlight.card && <p>Efecto: {describeCard(spotlight.card)}</p>}<small>Tocá para continuar</small></div>
        </div>
      </div>}
      {!isOnline && cover && game.result === 'playing' && <div className="overlay"><button className="overlay-home" onClick={returnToCover}>Portada</button><div className="modal-card"><div className="modal-icon"><Hand size={25} /></div><div className="section-kicker">SIGUIENTE TURNO</div><h2>Pasá el dispositivo</h2><p>Es el turno de <strong>{active.name}</strong>, torre {colors[active.towerId]}. Cuando estés listo, revelá tu mano.</p><button className="primary-button w-full mt-6" onClick={() => setCover(false)}>Estoy listo <ChevronRight size={17} /></button></div></div>}
      {game.result !== 'playing' && <div className="overlay"><button className="overlay-home" onClick={returnToCover}>Portada</button><div className="modal-card"><div className="modal-icon"><Flame size={25} /></div><div className="section-kicker">FIN DE LA PARTIDA</div><h2>{game.result === 'draw' ? '¡Es un empate!' : '¡Tenemos un ganador!'}</h2><p>{game.result === 'draw' ? 'Todas las torres cayeron ante el fuego.' : `${game.players.find((p) => p.id === game.winnerId)?.name} protegió su torre y sobrevivió al incendio.`}</p><button className="primary-button w-full mt-6" onClick={() => isOnline ? leaveOnline() : newGameScreen(false)}>{isOnline ? 'Salir de sala' : 'Nueva partida'} <ChevronRight size={17} /></button></div></div>}
    </main>
  )
}

export default App
