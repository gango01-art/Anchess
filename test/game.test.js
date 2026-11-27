import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Match, promotions } from '../src/game.js'
import { worlds } from '../src/worlds.js'

const [naruto, onePiece, jujutsu] = worlds
const pair = { w: naruto, b: onePiece }
const play = (match, from, to) => assert.equal(match.play({ from, to }), true)
const power = (match, from, to) => assert.equal(match.play({ from, to }, true), true)

test('a shadow clone creates a pawn and spends the shared pawn charge and turn', () => {
  const match = new Match(pair)
  power(match, 'e2', 'd3')
  assert.deepEqual(match.chess.get('d3'), { type: 'p', color: 'w' })
  assert.equal(match.chess.get('e2').type, 'p')
  assert.equal(match.chess.turn(), 'b')
  assert.equal(match.history[0].ability, 'Теневой клон')
  play(match, 'e7', 'e5')
  assert.deepEqual(match.powerMoves('f2'), [])
})

test('black pawn powers use the black direction and summoning avoids the back rank', () => {
  const black = new Match({ w: onePiece, b: naruto }, '4k3/3p4/8/8/8/8/8/4K3 b - - 0 1')
  assert.deepEqual(black.powerMoves('d7').map((move) => move.to).sort(), ['c6', 'e6'])
  const end = new Match(pair, '7k/3P4/8/8/8/8/8/4K3 w - - 0 1')
  assert.deepEqual(end.powerMoves('d7'), [])
  assert.deepEqual(end.normalMoves('d7').map((move) => move.promotion).sort(), [...promotions].sort())
})

test('Madara unlocks a meteor by taking a queen, then clears enemy pieces in a cross', () => {
  const match = new Match(pair, '7r/4k3/3r4/3pbp2/4P3/8/4q3/4K3 w - - 14 1')
  assert.equal(match.powerStatus('w', 'k'), 'locked')
  assert.deepEqual(match.powerMoves('e1'), [])
  play(match, 'e1', 'e2')
  assert.equal(match.powerStatus('w', 'k'), 'ready')
  play(match, 'e7', 'e6')
  const target = match.powerMoves('e2').find((move) => move.to === 'e5')
  assert.deepEqual(target.area, ['e5', 'e6', 'f5', 'e4', 'd5'])
  assert.ok(match.powerMoves('e2').some(({ to }) => to === 'h7'))
  assert.ok(!match.powerMoves('e2').some(({ to }) => to === 'h8'))
  power(match, 'e2', 'e5')
  for (const square of ['d5', 'e5', 'f5']) assert.equal(match.chess.get(square), undefined)
  assert.equal(match.chess.get('e2').type, 'k')
  assert.equal(match.chess.get('e6').type, 'k')
  assert.deepEqual(match.chess.get('e4'), { type: 'p', color: 'w' })
  assert.equal(match.chess.get('d6').type, 'r')
  assert.equal(match.chess.fen().split(' ')[4], '0')
  assert.equal(match.powerStatus('w', 'k'), 'used')
})

test('another character taking a queen does not unlock Madara’s meteor', () => {
  const match = new Match(pair, '4k3/8/8/8/8/8/q7/R3K3 w - - 0 1')
  play(match, 'a1', 'a2')
  assert.equal(match.powerStatus('w', 'k'), 'locked')
})

test('ranged strikes respect blockers or pierce them according to the character', () => {
  const gaara = new Match(pair, '4k3/8/8/8/8/r7/P7/R3K3 w - - 0 1')
  assert.equal(gaara.play({ from: 'a1', to: 'a3' }, true), false)
  const kakashi = new Match(pair, '4k3/8/8/8/5r2/8/3P4/2B1K3 w - - 0 1')
  power(kakashi, 'c1', 'f4')
  assert.equal(kakashi.chess.get('f4'), undefined)
  assert.equal(kakashi.chess.get('c1').type, 'b')
  assert.equal(kakashi.chess.get('d2').type, 'p')
})

test('swap and pull relocate both sides without capturing', () => {
  const sasuke = new Match(pair, '4k3/8/8/8/8/3n4/8/3QK3 w - - 0 1')
  power(sasuke, 'd1', 'd3')
  assert.deepEqual(sasuke.chess.get('d1'), { type: 'n', color: 'b' })
  assert.equal(sasuke.chess.get('d3').type, 'q')
  const robin = new Match({ w: onePiece, b: naruto }, '4k3/8/8/8/8/5n2/8/3BK3 w - - 0 1')
  power(robin, 'd1', 'f3')
  assert.equal(robin.chess.get('f3'), undefined)
  assert.deepEqual(robin.chess.get('e2'), { type: 'n', color: 'b' })
  assert.equal(robin.chess.get('d1').type, 'b')
})

test('a power cannot expose its own king or capture the enemy king', () => {
  const match = new Match(pair, 'k3r3/8/8/8/8/8/4N3/4K3 w - - 0 1')
  const moves = match.powerMoves('e2')
  assert.ok(moves.length > 0)
  assert.ok(moves.every((move) => move.to[0] === 'e'))
  const rook = new Match(pair, 'k7/8/8/8/R7/8/8/4K3 w - - 0 1')
  assert.equal(rook.powerMoves('a4').some((move) => move.to === 'a8'), false)
})

test('a king escape prevents an ordinary checkmate from ending the battle', () => {
  const match = new Match({ w: onePiece, b: naruto })
  play(match, 'f2', 'f3')
  play(match, 'e7', 'e5')
  play(match, 'g2', 'g4')
  play(match, 'd8', 'h4')
  assert.equal(match.chess.isCheckmate(), true)
  assert.equal(match.history.at(-1).notation, 'Qh4+')
  assert.equal(match.outcome(), null)
  power(match, 'e1', 'e3')
})

test('checkmate ends the battle if no power can save the king', () => {
  const match = new Match({ w: onePiece, b: naruto }, '7k/6Q1/5K2/8/8/8/8/8 b - - 0 1')
  assert.deepEqual(match.outcome(), { winner: 'w', reason: 'Мат' })
})

test('insufficient material accounts for a bishop that can summon a pawn', () => {
  const loneKnight = new Match(pair, '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1')
  assert.deepEqual(loneKnight.outcome(), { reason: 'Недостаточно фигур' })
  const bishop = new Match({ w: jujutsu, b: naruto }, '4k3/8/8/8/8/8/8/2B1K3 w - - 0 1')
  assert.equal(bishop.chess.isInsufficientMaterial(), true)
  assert.equal(bishop.outcome(), null)
  power(bishop, 'c1', 'd2')
  assert.equal(bishop.chess.get('d2').type, 'p')
})

test('moving a rook with a power removes castling rights on its side', () => {
  const match = new Match({ w: jujutsu, b: onePiece }, '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1')
  power(match, 'h1', 'h3')
  assert.equal(match.chess.fen().split(' ')[2], 'Q')
})

test('regular en passant captures remain available', () => {
  const match = new Match(pair)
  play(match, 'e2', 'e4')
  play(match, 'a7', 'a6')
  play(match, 'e4', 'e5')
  play(match, 'd7', 'd5')
  play(match, 'e5', 'd6')
  assert.equal(match.chess.get('d5'), undefined)
  assert.equal(match.history.at(-1).captured, 'p')
})
