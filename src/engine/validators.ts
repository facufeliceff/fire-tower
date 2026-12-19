import { BOARD_SIZE } from './types.ts'
import type { Board, BoardIndex, Cell, Offset, Pattern, Position, WindDirection } from './types.ts'

export type Rotation = 0 | 90 | 180 | 270
export type Coordinate = { row: number; col: number }

export class InvalidMoveError extends Error {}

export const WIND_OFFSETS: Record<WindDirection, Offset> = {
  N: { dx: 0, dy: -1 }, E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 }, W: { dx: -1, dy: 0 },
}

export const ORTHOGONAL: readonly Offset[] = Object.values(WIND_OFFSETS)

export function position(row: number, col: number): Position {
  if (!Number.isInteger(row) || !Number.isInteger(col) ||
      row < 0 || col < 0 || row >= BOARD_SIZE || col >= BOARD_SIZE) {
    throw new InvalidMoveError(`Coordenada fuera del tablero: ${row},${col}`)
  }
  return { row: row as BoardIndex, col: col as BoardIndex }
}

export function cellAt(board: Board, point: Coordinate): Cell | undefined {
  if (!Number.isInteger(point.row) || !Number.isInteger(point.col)) return undefined
  return board[point.row]?.[point.col]
}

export function isFire(cell: Cell | undefined): boolean {
  return cell?.state === 'fire' || cell?.state === 'eternal_flame' || cell?.burnedTower === true
}

export function neighbors(point: Coordinate): Coordinate[] {
  return ORTHOGONAL.map(({ dx, dy }) => ({ row: point.row + dy, col: point.col + dx }))
}

export function rotatePattern(offsets: readonly Offset[], rotation: Rotation, mirror = false): Offset[] {
  if (![0, 90, 180, 270].includes(rotation)) throw new InvalidMoveError('Rotación inválida')
  return offsets.map(({ dx, dy }) => {
    let x = mirror ? -dx : dx
    let y = dy
    for (let angle = 0; angle < rotation; angle += 90) [x, y] = [-y, x]
    return { dx: x || 0, dy: y || 0 }
  })
}

export function patternPositions(pattern: Pattern, origin: Coordinate, rotation: Rotation, mirror = false): Position[] {
  if (!pattern.rotations.includes(rotation) || (mirror && !pattern.mirror)) {
    throw new InvalidMoveError('Transformación no permitida para esta carta')
  }
  const result = rotatePattern(pattern.offsets, rotation, mirror)
    .map(({ dx, dy }) => position(origin.row + dy, origin.col + dx))
  requireDistinct(result)
  return result
}

export function requireDistinct(points: readonly Coordinate[]): void {
  if (new Set(points.map(({ row, col }) => `${row},${col}`)).size !== points.length) {
    throw new InvalidMoveError('Hay casillas repetidas')
  }
}

export function validateFire(board: Board, points: readonly Position[]): void {
  if (!points.length) throw new InvalidMoveError('Debe colocarse al menos una gema')
  requireDistinct(points)
  if (points.some((p) => cellAt(board, p)?.state !== 'empty' || cellAt(board, p)?.burnedTower)) throw new InvalidMoveError('El fuego requiere casillas vacías')
  const remaining = new Set(points.map((p) => `${p.row},${p.col}`))
  const connected = points.filter((p) => neighbors(p).some((n) => isFire(cellAt(board, n))))
  while (connected.length) {
    const point = connected.pop()!
    const key = `${point.row},${point.col}`
    if (!remaining.delete(key)) continue
    for (const neighbor of neighbors(point)) {
      if (remaining.has(`${neighbor.row},${neighbor.col}`)) {
        connected.push(position(neighbor.row, neighbor.col))
      }
    }
  }
  if (remaining.size) throw new InvalidMoveError('El fuego debe conectarse ortogonalmente con el fuego existente')
}

export function validateFirebreaks(board: Board, points: readonly Position[]): void {
  if (!points.length) throw new InvalidMoveError('Debe colocarse al menos un cortafuego')
  requireDistinct(points)
  for (const point of points) {
    const cell = cellAt(board, point)
    if (!cell || cell.state !== 'empty' || cell.towerTarget) throw new InvalidMoveError('Casilla inválida para cortafuego')
    if (neighbors(point).some((neighbor) =>
      cellAt(board, neighbor)?.state === 'firebreak' ||
      points.some((other) => other.row === neighbor.row && other.col === neighbor.col),
    )) throw new InvalidMoveError('Los cortafuegos no pueden tocarse ortogonalmente')
  }
}

export function validateWater(board: Board, points: readonly Position[]): void {
  if (!points.length) throw new InvalidMoveError('Debe apagarse al menos una gema')
  requireDistinct(points)
  if (points.some((p) => {
    const cell = cellAt(board, p)
    return !cell || cell.state !== 'fire' || cell.towerArea !== null
  })) throw new InvalidMoveError('El agua solo puede apagar fuego fuera de las áreas de torre')
}

export function windDestinations(board: Board, direction: WindDirection): Position[] {
  const { dx, dy } = WIND_OFFSETS[direction]
  return board.flat().filter((cell) => cell.state === 'empty' && !cell.burnedTower &&
    isFire(cellAt(board, { row: cell.position.row - dy, col: cell.position.col - dx })),
  ).map((cell) => cell.position)
}

export function validateWindPlacement(board: Board, point: Position, direction: WindDirection): void {
  if (!windDestinations(board, direction).some((p) => p.row === point.row && p.col === point.col)) {
    throw new InvalidMoveError('La gema debe avanzar desde el fuego en la dirección indicada')
  }
}
