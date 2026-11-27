export const newPlayerToken = () => crypto.randomUUID()

export function loadPlayerToken(id) {
  return sessionStorage.getItem(`anchess-player-${id}`)
}

export function savePlayerToken(id, token) {
  sessionStorage.setItem(`anchess-player-${id}`, token)
}

export function roomUrl(id, invite) {
  const url = new URL(location.href)
  if (id) url.searchParams.set('room', id)
  else url.searchParams.delete('room')
  url.hash = invite ? new URLSearchParams({ invite }).toString() : ''
  return url
}

export async function roomRequest(id, action, token, data) {
  const endpoint = ['/api/rooms', id, action].filter(Boolean).join('/')
  const options = { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
  if (data !== undefined) {
    options.method = 'POST'
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(data)
  }
  let response
  try {
    response = await fetch(endpoint, options)
  } catch {
    throw new Error('Связь с комнатой потеряна. Повторяем подключение…')
  }
  const body = await response.json().catch(() => null)
  if (!body || (!response.ok && !body.error)) {
    throw new Error('Сервер комнат недоступен. Для локальной проверки запусти npm run dev:online.')
  }
  if (!response.ok) throw new Error(body.error)
  return body
}
