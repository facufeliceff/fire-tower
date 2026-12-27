import { TOWERS } from './types.ts'
import type { Card, GameState, Pattern, Player, Position } from './types.ts'
import type { CardMove, GameAction } from './gameEngine.ts'
import {
  cellAt, InvalidMoveError, isFire, neighbors, patternPositions, position,
  validateFire, validateFirebreaks, validateWater, windDestinations,
} from './validators.ts'

type Choice = { action: GameAction; description: string }
type Candidate = { move: CardMove; points: Position[] }

const distance = (a: Position, b: Position) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col)

function target(player: Player): Position {
  const tower = TOWERS.find((entry) => entry.id === player.towerId)
  if (!tower) throw new Error('Torre del bot inexistente')
  return tower.target
}

function attackScore(state: GameState, player: Player, point: Position): number {
  const opponents = state.players.filter((p) => p.id !== player.id && p.status === 'active')
  if (!opponents.length) return 0
  const closest = Math.min(...opponents.map((p) => distance(point, target(p))))
  return distance(point, target(player)) - closest * 2
}

function firePathDistance(state: GameState, destination: Position, blocked: ReadonlySet<string>): number {
  const start = state.board.flat()
    .filter((cell) => isFire(cell) && cell.position)
    .map((cell) => cell.position)
  const queue = start.map((point) => ({ point, distance: 0 }))
  const visited = new Set<string>()
  for (const point of start) visited.add(`${point.row},${point.col}`)

  for (let index = 0; index < queue.length; index++) {
    const { point, distance: steps } = queue[index]
    if (point.row === destination.row && point.col === destination.col) return steps
    for (const adjacent of neighbors(point)) {
      const cell = cellAt(state.board, adjacent)
      if (!cell || cell.state === 'firebreak' || blocked.has(`${cell.position.row},${cell.position.col}`)) continue
      const key = `${cell.position.row},${cell.position.col}`
      if (visited.has(key)) continue
      visited.add(key)
      queue.push({ point: cell.position, distance: steps + 1 })
    }
  }
  return Number.POSITIVE_INFINITY
}

export function defensiveFirebreakScore(state: GameState, player: Player, points: Position[], explosionFire?: Position[]): number {
  const blocked = new Set(points.map((point) => `${point.row},${point.col}`))
  const currentBot = { tower: target(player) }
  const otherTowers = state.players
    .filter((entry) => entry.id !== player.id)
    .map(target)
  for (const point of points) {
    const distToSelf = distance(point, currentBot.tower)
    const distToEnemy = otherTowers.length
      ? Math.min(...otherTowers.map((tower) => distance(point, tower)))
      : Number.POSITIVE_INFINITY
    if (distToEnemy <= 4 || distToEnemy < distToSelf) return Number.NEGATIVE_INFINITY
  }

  const beforeOwnThreat = firePathDistance(state, currentBot.tower, new Set())
  if (!Number.isFinite(beforeOwnThreat)) return -1000
  let after = state
  if (explosionFire) {
    after = structuredClone(state)
    for (const point of points) after.board[point.row][point.col].state = 'firebreak'
    for (const point of explosionFire) after.board[point.row][point.col].state = 'fire'
  }
  const afterOwnThreat = firePathDistance(after, currentBot.tower, blocked)
  const threatReduction = Number.isFinite(afterOwnThreat)
    ? afterOwnThreat - beforeOwnThreat
    : state.board.flat().length
  if (threatReduction <= 0) return -1000
  return threatReduction * 2000 + 500 -
    Math.min(...points.map((point) => distance(point, currentBot.tower)))
}

function bestPoint(state: GameState, player: Player, points: Position[]): Position | undefined {
  const opponents = state.players.filter((p) => p.id !== player.id && p.status === 'active')
  const closest = (point: Position) => opponents.length
    ? Math.min(...opponents.map((p) => distance(point, target(p)))) : 0
  return points.reduce<Position | undefined>((best, point) => {
    if (!best || closest(point) < closest(best) ||
        (closest(point) === closest(best) && distance(point, target(player)) > distance(best, target(player)))) return point
    return best
  }, undefined)
}

function patterns(state: GameState, pattern: Pattern, patternIndex: number,
  validate: typeof validateFire): Candidate[] {
  const result: Candidate[] = []
  for (const cell of state.board.flat()) {
    for (const rotation of pattern.rotations) {
      for (const mirror of pattern.mirror ? [false, true] : [false]) {
        try {
          const points = patternPositions(pattern, cell.position, rotation, mirror)
          validate(state.board, points)
          result.push({ move: { kind: 'pattern', origin: cell.position, rotation, mirror, patternIndex }, points })
        } catch (error) {
          if (!(error instanceof InvalidMoveError)) throw error
        }
      }
    }
  }
  return result
}

function defensivePlacements(state: GameState, card: Card): Candidate[] {
  const effect = card.effect
  if (effect.kind === 'explosion') return explosionCandidates(state)
  const single: Pattern = { offsets: [{ dx: 0, dy: 0 }], rotations: [0], mirror: false }
  const options = effect.kind === 'place_firebreak' ? effect.patterns :
    effect.kind === 'reforest_deforest' ? [single] : []
  return options.flatMap((pattern, index) =>
    patterns(state, pattern, index, validateFirebreaks).filter(({ points }) =>
      points.every((point) => cellAt(state.board, point)?.towerArea === null)).map((candidate) =>
      effect.kind === 'reforest_deforest'
        ? { move: { kind: 'reforest', action: 'place', positions: candidate.points }, points: candidate.points }
        : candidate))
}

function defensiveCandidateScore(state: GameState, player: Player, candidate: Candidate): number {
  return candidate.move.kind === 'explosion'
    ? defensiveFirebreakScore(state, player, [candidate.move.center], candidate.points)
    : defensiveFirebreakScore(state, player, candidate.points)
}

export function bestDefensivePlacement(state: GameState, player: Player, card: Card): CardMove | undefined {
  let best: { score: number; move: CardMove } | undefined
  for (const candidate of defensivePlacements(state, card)) {
    const score = defensiveCandidateScore(state, player, candidate)
    if (score > 0 && (!best || score > best.score)) best = { score, move: candidate.move }
  }
  return best?.move
}

function explosionCandidates(state: GameState): Candidate[] {
  const cells = state.board.flat()
  return cells.filter((c) => c.state === 'fire').map((c) => ({
    move: { kind: 'explosion', center: c.position },
    points: cells.filter((other) => other.state === 'empty' && !other.burnedTower &&
      Math.abs(other.position.row - c.position.row) <= 1 && Math.abs(other.position.col - c.position.col) <= 1)
      .map((other) => other.position),
  }))
}

function candidates(state: GameState, card: Card, player: Player): Candidate[] {
  const cells = state.board.flat()
  const effect = card.effect
  switch (effect.kind) {
    case 'place_fire': return patterns(state, effect.pattern, 0, validateFire)
    case 'place_firebreak': return defensivePlacements(state, card)
    case 'extinguish': {
      if (effect.selection.kind === 'pattern') return patterns(state, effect.selection.pattern, 0, validateWater)
      const { min, max } = effect.selection
      const points = cells.filter((c) => c.state === 'fire' && !c.towerArea)
        .map((c) => c.position).sort((a, b) => distance(a, target(player)) - distance(b, target(player)))
        .slice(0, max)
      return points.length >= min ? [{ move: { kind: 'positions', positions: points }, points }] : []
    }
    case 'wind_shift': {
      const points = windDestinations(state.board, effect.direction)
      return [
        { move: { kind: 'wind', option: 'change' }, points: [] },
        { move: { kind: 'wind', option: 'roll' }, points: [] },
        ...points.map((p): Candidate => ({ move: { kind: 'wind', option: 'place', position: p }, points: [p] })),
      ]
    }
    case 'wind_die': return [{ move: { kind: 'wind', option: 'roll' }, points: [] }]
    case 'explosion': return explosionCandidates(state)
    case 'burning_snag': return cells.flatMap(({ position: origin }) => {
      if (origin.row === 15 || origin.col === 15) return []
      const points = [origin, position(origin.row + 1, origin.col), position(origin.row, origin.col + 1),
        position(origin.row + 1, origin.col + 1)]
        .filter((p) => cellAt(state.board, p)?.state === 'empty' && !cellAt(state.board, p)?.burnedTower)
      return points.some((p) => neighbors(p).some((n) => isFire(cellAt(state.board, n))))
        ? [{ move: { kind: 'snag', origin }, points }] : []
    })
    case 'reforest_deforest': {
      const existing = cells.find((c) => c.state === 'firebreak')
      if (existing) return [{ move: { kind: 'reforest', action: 'remove', positions: [existing.position] }, points: [existing.position] }]
      return defensivePlacements(state, card)
    }
    case 'firestorm':
    case 'mutual_aid': return []
  }
}

function chooseCard(state: GameState, player: Player, cards: Card[], shadow: boolean): Choice | undefined {
  let best: { score: number; choice: Choice } | undefined
  for (const card of cards) {
    for (const candidate of candidates(state, card, player)) {
      let score: number
      if (card.effect.kind === 'extinguish') {
        const nearest = Math.min(...candidate.points.map((p) => distance(p, target(player))))
        score = nearest <= 5 && !shadow ? 100 - nearest + candidate.points.length : -100 - nearest
      } else if (card.effect.kind === 'place_firebreak' || card.effect.kind === 'explosion' ||
          (card.effect.kind === 'reforest_deforest' &&
            candidate.move.kind === 'reforest' && candidate.move.action === 'place')) {
        score = defensiveCandidateScore(state, player, candidate)
        if (!(score > 0)) continue
      } else if (card.category === 'fire' || card.category === 'wind') {
        score = candidate.points.length
          ? Math.max(...candidate.points.map((p) => attackScore(state, player, p)))
          : -20
      } else {
        score = -50
      }
      if (!best || score > best.score) best = {
        score,
        choice: {
          action: shadow ? { type: 'shadow_south', cardId: card.id, move: candidate.move }
            : { type: 'play_card', cardId: card.id, move: candidate.move },
          description: `jugó ${card.name}${shadow ? ' como Shadow' : ''}.`,
        },
      }
    }
  }
  return best?.choice
}

export function chooseBotAction(state: GameState): Choice {
  if (state.result !== 'playing') throw new Error('La partida terminó')
  const player = state.players.find((p) => p.id === state.activePlayerId)
  if (!player) throw new Error('Jugador activo inexistente')
  if (state.phase === 'wind_advance' || state.phase === 'main_action') {
    if (player.personalCard === 'bucket') {
      const fire = state.board.flat().filter((c) => c.state === 'fire' && c.towerArea === player.towerId)
        .map((c) => c.position)
      if (fire.length) {
        const lines = fire.flatMap((p) => [fire.filter((q) => q.row === p.row), fire.filter((q) => q.col === p.col)])
        const points = lines.reduce((best, line) => line.length > best.length ? line : best)
        return { action: { type: 'bucket', positions: points }, description: 'usó Bucket para proteger su torre.' }
      }
    }
    if (state.phase === 'wind_advance') {
      const point = bestPoint(state, player, windDestinations(state.board, state.wind))
      return { action: { type: 'wind_advance', position: point }, description: point ? 'avanzó el fuego con el viento.' : 'omitió el viento bloqueado.' }
    }
    return chooseCard(state, player, player.hand, false) ??
      { action: { type: 'discard', cardIds: player.hand.map((c) => c.id) }, description: 'descartó y repuso su mano.' }
  }
  if (state.phase === 'shadow_action') {
    const direction = state.shadowDirections[0]
    if (!direction) return { action: { type: 'shadow_roll' }, description: 'tiró el dado de Shadow.' }
    if (direction === 'N') {
      const points = state.board.flat().filter((c) => c.state === 'empty' && !c.burnedTower &&
        neighbors(c.position).some((n) => isFire(cellAt(state.board, n)))).map((c) => c.position)
      return { action: { type: 'shadow_north', position: bestPoint(state, player, points) }, description: 'resolvió la gema de Shadow.' }
    }
    if (direction === 'W') return { action: { type: 'shadow_west', wind: state.wind }, description: 'resolvió el viento de Shadow.' }
    throw new Error('Dirección de Shadow inválida')
  }
  if (state.phase === 'shadow_east') {
    const point = bestPoint(state, player, windDestinations(state.board, state.shadowDirections[0]))
    return { action: { type: 'shadow_east_step', position: point ?? null }, description: 'resolvió una tirada de Shadow.' }
  }
  if (state.phase === 'shadow_south') {
    return chooseCard(state, player, state.shadowCards, true) ??
      { action: { type: 'shadow_south_skip', defensive: true }, description: 'descartó las cartas de Shadow sin jugadas útiles.' }
  }
  throw new Error('Fase de bot inválida')
}
