import { Chess, SQUARES } from 'chess.js'
import { powerEffects } from './powers.js'

const castlingByCorner = { a1: 'Q', h1: 'K', a8: 'q', h8: 'k' }
export const promotions = ['q', 'r', 'b', 'n']

export class Match {
  constructor(worlds, fen) {
    this.chess = new Chess(fen)
    this.worlds = worlds
    this.used = { w: new Set(), b: new Set() }
    this.meteorReady = { w: false, b: false }
    this.history = []
    this.positions = new Map()
    this.recordPosition()
  }

  positionKey() {
    const position = this.chess.fen().split(' ').slice(0, 4).join(' ')
    return [position, ...['w', 'b'].map((color) => (
      [...this.used[color]].sort().join('') + Number(this.meteorReady[color])
    ))].join('/')
  }

  recordPosition() {
    const key = this.positionKey()
    this.positions.set(key, (this.positions.get(key) ?? 0) + 1)
  }

  normalMoves(from) {
    return this.chess.moves({ square: from, verbose: true })
  }

  powerStatus(color, type) {
    if (this.used[color].has(type)) return 'used'
    if (this.worlds[color].powers[type].unlock && !this.meteorReady[color]) return 'locked'
    return 'ready'
  }

  powerMoves(from) {
    const piece = this.chess.get(from)
    if (!piece || piece.color !== this.chess.turn() || this.powerStatus(piece.color, piece.type) !== 'ready') return []
    const ability = this.worlds[piece.color].powers[piece.type]
    return powerEffects(this.chess, from, piece, ability).flatMap((move) => {
      const next = this.powerPosition(move)
      return next ? [{ ...move, next }] : []
    })
  }

  powerPosition({ changes, captured }) {
    const fen = this.chess.fen()
    const [, turn, castling, , halfmove, fullmove] = fen.split(' ')
    const next = new Chess(fen)
    for (const [square] of changes) next.remove(square)
    for (const [square, piece] of changes) {
      if (piece) next.put(piece, square)
    }
    if (next.isCheck()) return null

    let lostRights = ''
    let pawnChanged = false
    for (const [square, piece] of changes) {
      const previous = this.chess.get(square)
      lostRights += castlingByCorner[square] ?? ''
      if (previous?.type === 'k') lostRights += turn === 'w' ? 'KQ' : 'kq'
      if (previous?.type === 'p' || piece?.type === 'p') pawnChanged = true
    }
    const rights = [...castling].filter((right) => !lostRights.includes(right)).join('')
    const board = next.fen().split(' ')[0]
    return new Chess([
      board, turn === 'w' ? 'b' : 'w', rights || '-', '-',
      captured.length || pawnChanged ? 0 : Number(halfmove) + 1,
      Number(fullmove) + (turn === 'b' ? 1 : 0),
    ].join(' '))
  }

  play({ from, to, promotion }, usePower = false) {
    const color = this.chess.turn()
    const piece = this.chess.get(from)
    const moves = usePower ? this.powerMoves(from) : this.normalMoves(from)
    const move = moves.find((entry) => entry.to === to && entry.promotion === promotion)
    if (!move || !piece) return false

    let notation
    if (usePower) {
      this.chess = move.next
      this.used[color].add(piece.type)
      switch (move.effect) {
        case 'meteor': notation = `${to} ×${move.captured.length}`; break
        case 'summon': notation = `+ ${to}`; break
        case 'swap': notation = `${from} ⇄ ${to}`; break
        case 'pull': notation = `${to} → ${move.changes[1][0]}`; break
        default: notation = `${from} ${move.captured.length ? '×' : '→'} ${to}`
      }
      if (this.chess.isCheck()) notation += this.chess.isCheckmate() && !this.canUsePower() ? '#' : '+'
    } else {
      notation = this.chess.move({ from, to, promotion }).san
      if (piece.type === 'k' && move.captured === 'q' && this.worlds[color].powers.k.unlock) {
        this.meteorReady[color] = true
      }
      if (notation.endsWith('#') && this.canUsePower()) notation = notation.replace(/#$/, '+')
    }
    this.history.push({
      from, to, color, notation, ability: move.ability, piece: piece.type,
      captured: usePower ? undefined : move.captured,
      affected: usePower ? move.changes.map(([square]) => square) : [],
      area: usePower ? move.area : undefined,
    })
    this.recordPosition()
    return true
  }

  canUsePower() {
    return SQUARES.some((square) => this.powerMoves(square).length > 0)
  }

  outcome() {
    const color = this.chess.turn()
    const pieces = this.chess.board().flat().filter(Boolean)
    if (this.chess.moves().length === 0 && !this.canUsePower()) {
      return this.chess.isCheck()
        ? { winner: color === 'w' ? 'b' : 'w', reason: 'Мат' }
        : { reason: 'Пат' }
    }
    const materialCanChange = pieces.some(({ type, color }) => {
      if (this.powerStatus(color, type) !== 'ready') return false
      const ability = this.worlds[color].powers[type]
      if (ability.effect === 'summon') return true
      if (pieces.length <= 3) return false
      return ability.effect === 'swap' || ability.effect === 'pull' || (
        type === 'b' && ability.effect === 'move' && ability.offsets.some(([dx, dy]) => (dx + dy) % 2 !== 0)
      )
    })
    if (this.chess.isInsufficientMaterial() && !materialCanChange) {
      return { reason: 'Недостаточно фигур' }
    }
    if (this.positions.get(this.positionKey()) >= 3) return { reason: 'Троекратное повторение' }
    if (this.chess.isDrawByFiftyMoves()) return { reason: 'Правило 50 ходов' }
    return null
  }
}
