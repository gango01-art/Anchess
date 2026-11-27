import '@fontsource-variable/onest'
import './style.css'
import { icon } from './icons.js'
import { Match, promotions } from './game.js'
import { pieces, pieceNames, worlds } from './worlds.js'
import { restoreMatch } from './online-match.js'
import { loadPlayerToken, newPlayerToken, roomRequest, roomUrl, savePlayerToken } from './online.js'

const sideNames = { w: 'Белые', b: 'Чёрные' }
const powerLabels = { used: 'Заряд потрачен', locked: 'Заблокировано' }
const files = 'abcdefgh'
const worldPair = (white, black) => ({ w: worlds[white], b: worlds[black] })
let match = new Match(worldPair(0, 1))
let phase = 'setup'
let selected = null
let usePower = false
let pendingMoves = []
let meteorTargets = new Map()
let result = null
let room = null
let playerToken = null
let onlineBusy = false
let polling = false

document.querySelector('#app').innerHTML = `
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand"><span class="brand-icon">${icon('swords')}</span><span>Anchess</span></div>
      <button class="button rules-button" data-action="rules">${icon('book')} Правила игры</button>
    </div>
  </header>
  <main class="shell">
    <header class="arena-heading">
      <h1>Шахматы вселенных</h1>
      <p id="game-mode">Два игрока · Один экран</p>
    </header>
    <div class="arena">
      <section class="board-panel" aria-label="Игровая арена">
        <div id="black-panel" class="side"></div>
        <div class="board" id="board" role="group" aria-label="Шахматная доска"></div>
        <div id="white-panel" class="side"></div>
        <div id="board-controls" class="board-controls"></div>
      </section>
      <aside class="match-panel" aria-labelledby="match-title">
        <header class="match-header">
          <h2 id="match-title">Партия</h2>
          <div id="turn-badge" class="turn-badge" aria-live="polite"></div>
        </header>
        <div class="match-actions" id="match-actions"></div>
        <section class="history" aria-labelledby="history-title">
          <header><h3 id="history-title">${icon('scroll')} История ходов</h3><span id="move-count"></span></header>
          <div id="history-content" class="history-content" tabindex="0"></div>
        </section>
      </aside>
    </div>
  </main>
  <dialog id="dialog" aria-labelledby="dialog-title"></dialog>
`

const board = document.querySelector('#board')
const dialog = document.querySelector('#dialog')

function showDialog(title, content, dismissible = true) {
  dialog.innerHTML = `
    <header><h2 id="dialog-title">${title}</h2>${dismissible ? `<button type="button" class="icon-button" data-action="close" aria-label="Закрыть">${icon('x')}</button>` : ''}</header>
    <div class="dialog-content">${content}</div>`
  if (!dialog.open) dialog.showModal()
}

function sidePanel(color) {
  const world = match.worlds[color]
  const active = phase === 'playing' && match.chess.turn() === color
  const remaining = Object.keys(world.powers).length - match.used[color].size
  return `
    <div class="world-card ${world.id}${phase === 'rolling' ? ' rolling' : ''}${active ? ' player-active' : ''}">
      <span class="world-icon">${icon(world.icon)}</span>
      <div class="world-card-content">
        <p class="player-color"><span class="player-dot ${color}" aria-hidden="true"></span>${sideNames[color]}</p>
        <h2>${world.name}</h2>
      </div>
      <button class="button powers-button" data-action="powers" data-color="${color}" aria-label="Способности: ${sideNames[color]}, зарядов ${remaining}" ${phase === 'rolling' ? 'disabled' : ''}>
        ${icon('zap')} Способности <span>${remaining}</span>
      </button>
    </div>`
}

function powerCard(color, type) {
  const ability = match.worlds[color].powers[type]
  const status = match.powerStatus(color, type)
  return `
    <div class="power-card${status === 'used' ? ' used' : ''}">
      <span class="mini-piece" aria-hidden="true">${pieces[type]}</span>
      <div>
        <p class="power-type">${pieceNames[type]} · ${ability.character}${powerLabels[status] ? ' · ' + powerLabels[status] : ''}</p>
        <h4>${ability.name}</h4>
        <p class="power-description">${ability.description}</p>
      </div>
    </div>`
}

function showPowers(color) {
  const world = match.worlds[color]
  showDialog(world.name, `
    <p>Каждый тип фигур может применить способность один раз за партию.</p>
    <div class="power-list ${world.id}">${Object.keys(world.powers).map((type) => powerCard(color, type)).join('')}</div>`)
}

function render() {
  const turnColor = match.chess.turn()
  document.querySelector('#game-mode').textContent = room ? `Онлайн · Ты играешь за ${room.color === 'w' ? 'белых' : 'чёрных'}` : 'Два игрока · Один экран'
  const whitePanel = document.querySelector('#white-panel')
  const blackPanel = document.querySelector('#black-panel')
  const upperPanel = room?.color === 'b' ? whitePanel : blackPanel
  const lowerPanel = room?.color === 'b' ? blackPanel : whitePanel
  if (board.previousElementSibling !== upperPanel) {
    board.before(upperPanel)
    board.after(lowerPanel)
  }
  whitePanel.innerHTML = sidePanel('w')
  blackPanel.innerHTML = sidePanel('b')
  document.querySelector('#match-actions').innerHTML = room ? `
    ${room.color === 'w' ? '<button class="button primary-button" data-action="copy-invite">Скопировать приглашение</button>' : ''}
    ${phase === 'finished' && room.color === 'w' ? '<button class="button secondary-button" data-action="online-restart">Новая партия</button>' : ''}
    <button class="button secondary-button" data-action="leave-room">Выйти из комнаты</button>
    <p id="online-status" role="status"></p>
  ` : `
    ${phase === 'playing' || phase === 'finished'
      ? `<button class="button secondary-button" data-action="restart">${icon('reset')} Переиграть</button>`
      : `<button class="button primary-button" data-action="start" ${phase === 'rolling' ? 'disabled' : ''}>${icon('play')} Начать бой</button>`}
    <button class="button secondary-button" data-action="roll" ${phase === 'rolling' ? 'disabled' : ''}>
      ${icon('dice')} ${phase === 'rolling' ? 'Рулетка крутится…' : 'Крутить рулетку'}
    </button>
    <button class="button secondary-button friend-button" data-action="play-friend" ${phase === 'rolling' ? 'disabled' : ''}>Играть с другом</button>
    <p id="online-status" role="status"></p>
  `

  let turnText = 'Ожидание боя'
  if (phase === 'rolling') turnText = 'Жеребьёвка'
  if (phase === 'waiting') turnText = 'Ждём друга'
  if (phase === 'playing') turnText = match.chess.isCheck() ? `${sideNames[turnColor]} · Шах` : `Ход ${turnColor === 'w' ? 'белых' : 'чёрных'}`
  if (phase === 'finished') turnText = result.winner ? `Победа · ${sideNames[result.winner]}` : 'Ничья'
  const badge = document.querySelector('#turn-badge')
  badge.className = `turn-badge ${phase === 'playing' || phase === 'finished' ? 'turn-active' : ''}`
  if (badge.textContent !== turnText) badge.innerHTML = `<i></i>${turnText}`
  renderBoard()
  renderHistory()
}

function canPlay() {
  return phase === 'playing' && (!room || (!onlineBusy && room.color === match.chess.turn()))
}

function renderBoard(focusSquare) {
  const active = canPlay()
  const color = match.chess.turn()
  const chosen = selected ? match.chess.get(selected) : null
  const powerMoves = chosen ? match.powerMoves(selected) : []
  const moves = chosen ? (usePower ? powerMoves : match.normalMoves(selected)) : []
  const destinations = new Map(moves.map((move) => [move.to, move]))
  meteorTargets = new Map(moves.filter((move) => move.area).map((move) => [move.to, move.area]))
  const last = match.history.at(-1)
  const checked = match.chess.isCheck()
  const positions = match.chess.board()
  const flipped = room?.color === 'b'
  if (flipped) positions.reverse().forEach((rank) => rank.reverse())
  const firstSquare = flipped ? 'e7' : 'e2'

  board.classList.toggle('active', active)
  board.classList.toggle('power-mode', usePower)
  board.innerHTML = positions.flatMap((rank, row) => rank.map((piece, column) => {
    const square = flipped ? files[7 - column] + (row + 1) : files[column] + (8 - row)
    const name = piece ? `${pieceNames[piece.type]}, ${sideNames[piece.color].toLowerCase()}` : 'пустая клетка'
    const classes = ['tile', (row + column) % 2 === 0 ? 'light' : 'dark']
    if (last?.from === square || last?.to === square || last?.affected.includes(square)) classes.push('last')
    if (selected === square) classes.push('selected')
    const target = destinations.get(square)
    if (target) {
      classes.push(piece || target.area ? 'capture' : 'destination')
      if (target.area) classes.push('meteor-target')
    }
    if (piece?.type === 'k' && piece.color === color && checked) classes.push('checked')
    return `<button type="button" data-square="${square}" class="${classes.join(' ')}" aria-label="${square}, ${name}${target?.area ? ', цель метеорита' : ''}" ${selected === square ? 'aria-pressed="true"' : ''} tabindex="${active && square === (focusSquare ?? selected ?? firstSquare) ? 0 : -1}" ${active ? '' : 'disabled'}>
      ${column === 0 ? `<span class="coordinate rank" aria-hidden="true">${square[1]}</span>` : ''}
      ${row === 7 ? `<span class="coordinate file" aria-hidden="true">${square[0]}</span>` : ''}
      ${piece ? `<span class="piece piece-${piece.color}" aria-hidden="true">${pieces[piece.type]}</span>` : ''}
    </button>`
  })).join('')
  if (focusSquare) board.querySelector(`[data-square="${focusSquare}"]`)?.focus({ preventScroll: true })

  let hint = 'Рулетка выбирает вселенные для обеих сторон.'
  if (phase === 'rolling') hint = 'Выбираем вселенные…'
  if (phase === 'ready') hint = 'Вселенные выбраны.'
  if (phase === 'playing') hint = 'Выбери фигуру, чтобы увидеть её ходы.'
  if (phase === 'waiting') hint = 'Отправь приглашение другу, чтобы начать партию.'
  if (room && phase === 'playing' && !active) hint = onlineBusy ? 'Отправляем ход…' : 'Ход друга.'
  const power = chosen ? match.worlds[color].powers[chosen.type] : null
  const status = chosen ? match.powerStatus(color, chosen.type) : null
  if (chosen) {
    hint = usePower ? power.description : `${pieceNames[chosen.type]} · ${power.character} · ${selected}`
    if (status === 'locked') hint += ` · Условие: ${power.unlock.toLowerCase()}`
    if (status === 'ready' && !powerMoves.length) hint += ' · Нет целей для способности'
  }
  if (result) hint = result.reason
  document.querySelector('#board-controls').innerHTML = `
    <p id="board-hint" aria-live="polite">${icon(result ? 'flag' : 'sparkles')} ${hint}</p>
    ${power ? `<button class="button ability-button ${match.worlds[color].id}" data-action="use-power" aria-pressed="${usePower}" ${powerMoves.length ? '' : 'disabled'}>${icon('zap')} ${usePower ? 'Обычный ход' : powerLabels[status] ?? power.name}</button>` : ''}
  `
}

function renderHistory() {
  const { history } = match
  const content = document.querySelector('#history-content')
  document.querySelector('#move-count').textContent = history.length ? `Ходов: ${history.length}` : ''
  content.tabIndex = history.length ? 0 : -1
  if (!history.length) {
    content.innerHTML = '<p class="empty-history">Ходов пока нет</p>'
    return
  }
  const moveMarkup = (move) => move ? `
    <div class="move">
      <span class="history-piece piece-${move.color}" aria-hidden="true">${pieces[move.piece]}</span>
      <span>${move.notation}</span>
      ${move.ability ? `<small class="move-power">${icon('zap')}${move.ability}</small>` : ''}
    </div>` : ''
  content.innerHTML = `
    <ol class="move-list">${Array.from({ length: Math.ceil(history.length / 2) }, (_, index) => `
      <li><span class="move-number" aria-hidden="true">${index + 1}.</span>${moveMarkup(history[index * 2])}${moveMarkup(history[index * 2 + 1])}</li>
    `).join('')}</ol>`
  content.scrollTop = content.scrollHeight
}

function reset(pair, nextPhase) {
  match = new Match(pair)
  phase = nextPhase
  selected = null
  usePower = false
  pendingMoves = []
  result = null
  render()
}

function randomPair() {
  const first = Math.floor(Math.random() * worlds.length)
  const offset = 1 + Math.floor(Math.random() * (worlds.length - 1))
  return worldPair(first, (first + offset) % worlds.length)
}

function roll() {
  if (phase === 'rolling') return
  const finalPair = randomPair()
  const finish = () => {
    reset(finalPair, 'ready')
    document.querySelector('[data-action="start"]').focus({ preventScroll: true })
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish()
    return
  }

  const delays = [100, 100, 110, 120, 140, 160, 190, 230, 300]
  const rotate = (pair) => worldPair(
    (worlds.indexOf(pair.w) + 1) % worlds.length,
    (worlds.indexOf(pair.b) + 1) % worlds.length,
  )
  reset(rotate(match.worlds), 'rolling')
  function step(index) {
    if (index === delays.length) {
      finish()
      return
    }
    match.worlds = rotate(match.worlds)
    document.querySelector('#white-panel').innerHTML = sidePanel('w')
    document.querySelector('#black-panel').innerHTML = sidePanel('b')
    window.setTimeout(() => step(index + 1), delays[index])
  }
  window.setTimeout(() => step(0), 100)
}

function showImpact(area = []) {
  for (const cell of area) {
    board.querySelector(`[data-square="${cell}"]`).classList.add('blast-impact')
  }
}

function onlineStatus(message) {
  document.querySelector('#online-status').textContent = message
}

function applyRoom(snapshot) {
  if (room?.id === snapshot.id && room.revision >= snapshot.revision) return
  const recentArea = room?.id === snapshot.id && snapshot.moves.length === room.moves.length + 1
  room = snapshot
  match = restoreMatch(snapshot)
  result = match.outcome()
  phase = !snapshot.joined ? 'waiting' : result ? 'finished' : 'playing'
  selected = null
  usePower = false
  pendingMoves = []
  render()
  if (recentArea) showImpact(match.history.at(-1)?.area)
}

async function enterRoom(id, invite) {
  if (onlineBusy) return
  onlineBusy = true
  try {
    const stored = id && loadPlayerToken(id)
    if (id && !stored && !invite) throw new Error('Попроси друга прислать полную ссылку-приглашение.')
    const token = stored || newPlayerToken()
    if (id && invite) savePlayerToken(id, token)
    const snapshot = !id
      ? await roomRequest(null, null, token, {})
      : await roomRequest(id, invite ? 'join' : null, token, invite ? { invite } : undefined)
    savePlayerToken(snapshot.id, token)
    playerToken = token
    history.replaceState(null, '', roomUrl(snapshot.id))
    onlineBusy = false
    applyRoom(snapshot)
  } catch (error) {
    onlineStatus(error.message)
  } finally {
    onlineBusy = false
  }
}

async function refreshRoom() {
  if (!room || onlineBusy || polling) return
  const id = room.id
  polling = true
  try {
    const snapshot = await roomRequest(id, null, playerToken)
    if (room?.id === id && !onlineBusy) {
      applyRoom(snapshot)
      const status = document.querySelector('#online-status')
      if (status.dataset.reconnecting) {
        onlineStatus('')
        delete status.dataset.reconnecting
      }
    }
  } catch (error) {
    if (room?.id === id) {
      onlineStatus(error.message)
      document.querySelector('#online-status').dataset.reconnecting = 'true'
    }
  } finally {
    polling = false
  }
}

async function sendRoomAction(action, data) {
  if (!room || onlineBusy) return
  onlineBusy = true
  selected = null
  usePower = false
  pendingMoves = []
  renderBoard()
  onlineStatus(action === 'move' ? 'Отправляем ход…' : 'Начинаем партию…')
  try {
    const snapshot = await roomRequest(room.id, action, playerToken, { ...data, revision: room.revision })
    onlineBusy = false
    applyRoom(snapshot)
  } catch (error) {
    onlineBusy = false
    renderBoard()
    onlineStatus(error.message)
    void refreshRoom()
  }
}

async function copyInvite() {
  const link = roomUrl(room.id, room.invite).href
  try {
    await navigator.clipboard.writeText(link)
    onlineStatus('Приглашение скопировано.')
  } catch {
    showDialog('Приглашение', '<p>Скопируй ссылку и отправь другу.</p><input class="invite-input" aria-label="Ссылка-приглашение" readonly>')
    const input = dialog.querySelector('input')
    input.value = link
    input.select()
  }
}

function commit(move) {
  if (room) {
    void sendRoomAction('move', { from: move.from, to: move.to, promotion: move.promotion, usePower })
    return
  }
  if (!match.play({ from: move.from, to: move.to, promotion: move.promotion }, usePower)) return
  selected = null
  pendingMoves = []
  usePower = false
  result = match.outcome()
  if (result) phase = 'finished'
  render()
  showImpact(move.area)
  if (phase === 'playing') {
    const square = board.querySelector(`[data-square="${move.to}"]`)
    board.querySelector('[tabindex="0"]').tabIndex = -1
    square.tabIndex = 0
    square.focus({ preventScroll: true })
  }
}

function selectSquare(square, keyboard) {
  if (!canPlay() || pendingMoves.length) return
  if (selected) {
    const moves = (usePower ? match.powerMoves(selected) : match.normalMoves(selected))
      .filter((move) => move.to === square)
    if (moves.length > 1) {
      pendingMoves = moves
      showDialog('Превращение пешки', `
        <p>Выбери новую фигуру.</p><div class="promotion-options">${promotions.map((type) => `
          <button class="button secondary-button" data-action="promote" data-piece="${type}">
            <span class="mini-piece" aria-hidden="true">${pieces[type]}</span>${pieceNames[type]}
          </button>`).join('')}</div>`)
      return
    }
    if (moves.length === 1) {
      commit(moves[0])
      return
    }
  }
  const piece = match.chess.get(square)
  selected = piece?.color === match.chess.turn() && selected !== square ? square : null
  usePower = false
  renderBoard(keyboard ? square : undefined)
}

function previewMeteor(square) {
  board.querySelectorAll('.blast-zone').forEach((tile) => tile.classList.remove('blast-zone'))
  for (const cell of meteorTargets.get(square) ?? []) {
    board.querySelector(`[data-square="${cell}"]`).classList.add('blast-zone')
  }
}

board.addEventListener('pointerover', (event) => previewMeteor(event.target.closest('.tile')?.dataset.square))
board.addEventListener('focusin', (event) => previewMeteor(event.target.dataset.square))
board.addEventListener('pointerleave', () => previewMeteor(document.activeElement.dataset.square))
board.addEventListener('focusout', (event) => {
  if (!board.contains(event.relatedTarget)) previewMeteor()
})

board.addEventListener('keydown', (event) => {
  const square = event.target.dataset.square
  const offset = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]
  if (!offset || !square) return
  event.preventDefault()
  const perspective = room?.color === 'b' ? -1 : 1
  const file = files[files.indexOf(square[0]) + offset[0] * perspective]
  const rank = Number(square[1]) + offset[1] * perspective
  if (!file || rank < 1 || rank > 8) return
  board.querySelector('[tabindex="0"]').tabIndex = -1
  const target = board.querySelector(`[data-square="${file}${rank}"]`)
  target.tabIndex = 0
  target.focus()
})

document.querySelector('#app').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button || button.disabled) return
  if (button.dataset.square) {
    selectSquare(button.dataset.square, event.detail === 0)
    return
  }

  switch (button.dataset.action) {
    case 'play-friend':
      if (onlineBusy) break
      showDialog('Играть с другом', `
        <p>Создай приватную комнату и отправь ссылку другу. Ты играешь за белых, друг за чёрных. Вселенные определит рулетка.</p>
        ${match.history.length ? '<p>Текущая локальная партия завершится при переходе в комнату.</p>' : ''}
        <button class="button primary-button" data-action="create-room">Создать комнату</button>`)
      break
    case 'create-room':
      dialog.close()
      void enterRoom(null)
      break
    case 'copy-invite':
      void copyInvite()
      break
    case 'online-restart':
      void sendRoomAction('restart', {})
      break
    case 'leave-room':
      if (onlineBusy) break
      room = null
      playerToken = null
      history.replaceState(null, '', roomUrl())
      reset(worldPair(0, 1), 'setup')
      break
    case 'rules':
      showDialog('Правила игры', `
        <ol class="rules-list">
          <li><strong>Раздай вселенные.</strong> Рулетка выбирает две разные вселенные для белых и чёрных. Новая жеребьёвка сбрасывает доску.</li>
          <li><strong>Ходи по очереди.</strong> Действуют обычные шахматные ходы, взятие на проходе, рокировка и превращение пешки.</li>
          <li><strong>Применяй способности.</strong> Выбери свою фигуру, нажми кнопку с молнией под доской и выбери подсвеченную цель. Способность заменяет ход. На каждый тип фигур у стороны один заряд за партию.</li>
          <li><strong>Поставь мат.</strong> Способности могут спасти от шаха, но не могут оставить своего короля под шахом или поразить вражеского короля напрямую. Шах объявляют обычные шахматные атаки.</li>
        </ol>`)
      break
    case 'powers':
      showPowers(button.dataset.color)
      break
    case 'roll':
      if (phase === 'playing' && match.history.length) {
        showDialog('Сменить вселенные?', '<p>Текущая партия завершится.</p><button class="button primary-button" data-action="confirm-roll">Крутить рулетку</button>')
      } else roll()
      break
    case 'confirm-roll':
      dialog.close()
      roll()
      break
    case 'start':
      if (phase === 'setup' || phase === 'ready') {
        reset(match.worlds, 'playing')
        board.querySelector('[tabindex="0"]').focus({ preventScroll: true })
        if (window.matchMedia('(max-width: 760px)').matches) {
          document.querySelector('#black-panel').scrollIntoView({ block: 'start' })
        }
      }
      break
    case 'restart':
      if (phase === 'playing' && match.history.length) {
        showDialog('Переиграть бой?', '<p>Фигуры вернутся на исходные позиции, а способности восстановятся.</p><button class="button primary-button" data-action="confirm-restart">Переиграть</button>')
      } else reset(match.worlds, 'playing')
      break
    case 'confirm-restart':
      dialog.close()
      reset(match.worlds, 'playing')
      break
    case 'use-power':
      usePower = !usePower
      renderBoard(selected)
      break
    case 'promote': {
      const move = pendingMoves.find((entry) => entry.promotion === button.dataset.piece)
      if (move) {
        dialog.close()
        commit(move)
      }
      break
    }
    case 'close':
      dialog.close()
      break
  }
})

dialog.addEventListener('close', () => {
  pendingMoves = []
})

render()
const initialUrl = new URL(location.href)
const initialRoom = initialUrl.searchParams.get('room')
if (initialRoom) {
  const invite = new URLSearchParams(initialUrl.hash.slice(1)).get('invite')
  void enterRoom(initialRoom, invite)
}
window.setInterval(refreshRoom, 1250)
