import { worlds } from '../src/worlds.js'
import { restoreMatch } from '../src/online-match.js'

const uuid = /^[a-f0-9-]{36}$/
const square = /^[a-h][1-8]$/
const json = (value, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store' },
})
const reject = (error, status) => json({ error }, status)

function randomSides() {
  const [white, offset] = crypto.getRandomValues(new Uint32Array(2))
  const index = white % worlds.length
  return { w: worlds[index].id, b: worlds[(index + 1 + offset % (worlds.length - 1)) % worlds.length].id }
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (request.headers.has('Origin') && request.headers.get('Origin') !== origin) {
      return reject('Запрос с другого сайта отклонён.', 403)
    }
    if (pathname === '/api/rooms' && request.method === 'POST') {
      const id = crypto.randomUUID()
      const stub = env.ROOMS.get(env.ROOMS.idFromName(id))
      return stub.fetch(new Request(`${origin}/api/rooms/${id}/create`, request))
    }
    const route = /^\/api\/rooms\/([a-f0-9-]{36})(?:\/(join|move|restart))?$/.exec(pathname)
    if (!route) return reject('Комната не найдена.', 404)
    const stub = env.ROOMS.get(env.ROOMS.idFromName(route[1]))
    return stub.fetch(request)
  },
}

export class GameRoom {
  constructor(ctx) {
    this.storage = ctx.storage
  }

  async fetch(request) {
    const route = new URL(request.url).pathname.split('/')
    const [, , , id, action] = route
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '')
    if (!token || !uuid.test(token)) return reject('Нужен ключ игрока.', 401)

    if (request.method === 'GET' && !action) {
      const room = await this.storage.get('room')
      if (!room) return reject('Комната не найдена.', 404)
      const color = this.color(room, token)
      return color ? this.snapshot(room, id, color) : reject('Нужна ссылка-приглашение.', 403)
    }
    if (request.method !== 'POST' || !action) return reject('Действие недоступно.', 405)

    let body
    try {
      // The payload is only a move, a revision, or an invite.
      const text = await request.text()
      if (text.length > 1024) return reject('Запрос слишком большой.', 413)
      body = JSON.parse(text || '{}')
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid payload')
    } catch {
      return reject('Некорректный запрос.', 400)
    }

    return this.storage.transaction(async (txn) => {
      const room = await txn.get('room')
      if (action === 'create') {
        if (room) return reject('Комната уже существует.', 409)
        const fresh = { host: token, guest: null, invite: crypto.randomUUID(), sides: randomSides(), moves: [], revision: 0 }
        await txn.put('room', fresh)
        return this.snapshot(fresh, id, 'w')
      }
      if (!room) return reject('Комната не найдена.', 404)
      const color = this.color(room, token)

      if (action === 'join') {
        if (color) return this.snapshot(room, id, color)
        if (body.invite !== room.invite) return reject('Ссылка-приглашение недействительна.', 403)
        if (room.guest) return reject('Комната уже занята двумя игроками.', 409)
        room.guest = token
        return this.update(txn, room, id, 'b')
      }
      if (!color) return reject('Нужна ссылка-приглашение.', 403)
      if (body.revision !== room.revision) return reject('Партия обновилась. Попробуй ещё раз.', 409)
      if (!room.guest) return reject('Друг ещё не подключился.', 409)

      const match = restoreMatch(room)
      const result = match.outcome()
      if (action === 'restart') {
        if (color !== 'w' || !result) return reject('Начать новую партию может создатель после завершения боя.', 403)
        room.moves = []
        room.sides = randomSides()
        return this.update(txn, room, id, color)
      }
      if (action !== 'move') return reject('Действие недоступно.', 405)
      if (result || match.chess.turn() !== color) return reject('Этот ход сейчас недоступен.', 409)

      const { from, to, promotion, usePower } = body
      if (typeof from !== 'string' || typeof to !== 'string' || !square.test(from) || !square.test(to)
          || (promotion !== undefined && !['q', 'r', 'b', 'n'].includes(promotion))
          || typeof usePower !== 'boolean') return reject('Некорректный ход.', 400)
      if (!match.play({ from, to, promotion }, usePower)) return reject('Недопустимый ход.', 422)
      room.moves.push({ from, to, ...(promotion ? { promotion } : {}), usePower })
      return this.update(txn, room, id, color)
    })
  }

  color(room, token) {
    if (room.host === token) return 'w'
    if (room.guest === token) return 'b'
    return null
  }

  async update(txn, room, id, color) {
    room.revision++
    await txn.put('room', room)
    return this.snapshot(room, id, color)
  }

  snapshot(room, id, color) {
    return json({
      id, color, joined: Boolean(room.guest), sides: room.sides, moves: room.moves, revision: room.revision,
      ...(color === 'w' ? { invite: room.invite } : {}),
    })
  }
}
