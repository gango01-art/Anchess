import { Match } from './game.js'
import { worlds } from './worlds.js'

export function restoreMatch({ sides, moves }) {
  const byId = new Map(worlds.map((world) => [world.id, world]))
  const match = new Match({ w: byId.get(sides.w), b: byId.get(sides.b) })
  for (const move of moves) {
    if (!match.play(move, move.usePower)) throw new Error('Invalid room history')
  }
  return match
}
