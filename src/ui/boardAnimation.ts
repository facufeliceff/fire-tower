import type { Board, CellState, Position } from '../engine/types.ts'

export type BoardChange = { position: Position; before: CellState; after: CellState }

export function boardChanges(before: Board, after: Board): BoardChange[] {
  return before.flat().flatMap((cell) => {
    const next = after[cell.position.row][cell.position.col]
    return cell.state === next.state ? [] : [{ position: cell.position, before: cell.state, after: next.state }]
  })
}
