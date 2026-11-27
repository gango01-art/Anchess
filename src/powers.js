const files = 'abcdefgh'
const meteorCross = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]]

export function offsetSquare(from, dx, dy) {
  const file = files[files.indexOf(from[0]) + dx]
  const rank = Number(from[1]) + dy
  return file && rank >= 1 && rank <= 8 ? file + rank : null
}

function pathIsClear(chess, from, dx, dy) {
  const distance = Math.max(Math.abs(dx), Math.abs(dy))
  for (let step = 1; step < distance; step++) {
    if (chess.get(offsetSquare(from, step * Math.sign(dx), step * Math.sign(dy)))) return false
  }
  return true
}

const pawnCanStand = (piece, square) => piece.type !== 'p' || !/[18]$/.test(square)

export function powerEffects(chess, from, piece, ability) {
  const direction = ability.forward && piece.color === 'b' ? -1 : 1
  return ability.offsets.flatMap(([dx, dy]) => {
    const offset = dy * direction
    const to = offsetSquare(from, dx, offset)
    if (!to || (ability.clearPath && !pathIsClear(chess, from, dx, offset))) return []
    const hit = chess.get(to)
    const enemy = hit && hit.color !== piece.color && hit.type !== 'k'
    let changes
    let captured = []
    let area

    switch (ability.effect) {
      case 'move':
        if (hit && !(ability.canCapture && enemy)) return []
        changes = [[from], [to, piece]]
        if (enemy) captured = [to]
        break
      case 'swap':
        if (!hit || hit.type === 'k' || !pawnCanStand(hit, from) || !pawnCanStand(piece, to)) return []
        if (!ability.eitherSide && (hit.color === piece.color) !== Boolean(ability.friendly)) return []
        changes = [[from, hit], [to, piece]]
        break
      case 'strike':
        if (!enemy) return []
        changes = [[to]]
        captured = [to]
        break
      case 'pull': {
        if (!enemy) return []
        const landing = offsetSquare(to, -Math.sign(dx), -Math.sign(offset))
        changes = [[to], [landing, hit]]
        break
      }
      case 'summon':
        if (hit || /[18]$/.test(to)) return []
        changes = [[to, { type: 'p', color: piece.color }]]
        break
      case 'meteor':
        area = meteorCross.map(([x, y]) => offsetSquare(to, x, y)).filter(Boolean)
        captured = area.filter((square) => {
          const target = chess.get(square)
          return target && target.color !== piece.color && target.type !== 'k'
        })
        if (!captured.length) return []
        changes = captured.map((square) => [square])
        break
    }
    return [{ from, to, changes, captured, area, effect: ability.effect, ability: ability.name }]
  })
}
