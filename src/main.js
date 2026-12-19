import './style.css'
import { View } from './render.js'
import { Match, levels, STEP, CHARGE } from './match.js'
import { sound } from './audio.js'

const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)]
const paths = {
  trophy:
    '<path fill="#ffc82c" stroke="#ffdf59" d="M6 3h12v4c0 6-3 8-6 8s-6-2-6-8zm6 12v5m-4 1h8M6 5H2q0 7 5 7m11-7h4q0 7-5 7"/>',
  sound:
    '<path fill="currentColor" stroke="none" d="M2 8h4l6-5v18l-6-5H2z"/><path d="M16 8q4 4 0 8M19 4q7 8 0 16"/>',
  mute: '<path fill="currentColor" stroke="none" d="M2 8h4l6-5v18l-6-5H2z"/><path d="M16 9l6 6m0-6l-6 6"/>',
  expand: '<path d="M3 9V3h6M15 3h6v6M3 15v6h6m6 0h6v-6"/>',
  collapse: '<path d="M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6"/>',
  pause: '<path stroke-width="5" d="M7 5v14M17 5v14"/>',
  close: '<path d="M5 5l14 14M5 19L19 5"/>',
  gamepad:
    '<path stroke="none" fill="white" fill-rule="evenodd" d="M6.8 4h10.4c3.8 0 4.7 4 5.9 10.6 1.2 6.1-2.8 7.1-5.4 4.2l-2.3-2.6H8.6l-2.3 2.6C3.7 21.7-.3 20.7.9 14.6 2.1 8 3 4 6.8 4ZM6 7v2H4v2h2v2h2v-2h2V9H8V7Zm8.3 2a1.3 1.3 0 1 0 .01 2.6A1.3 1.3 0 0 0 14.3 9Zm3.5-2a1.3 1.3 0 1 0 .01 2.6A1.3 1.3 0 0 0 17.8 7Z"/>',
  pin: '<path fill="#ffcd1e" stroke="none" fill-rule="evenodd" d="M12 23S3 14.5 3 10a9 9 0 1 1 18 0c0 4.5-9 13-9 13Zm0-17a3.6 3.6 0 1 0 0 7.2A3.6 3.6 0 1 0 12 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  left: '<path d="M11 4l-8 8 8 8M4 12h17" stroke-width="4"/>',
  right: '<path d="M13 4l8 8-8 8M20 12H3" stroke-width="4"/>',
  jump: '<path d="M4 11l8-8 8 8M12 4v17" stroke-width="4"/>',
  kick: '<path d="M3 5l7 2-1 3q5 5 12 5l1 4q-7 4-21-3z" fill="currentColor"/><path d="M14 4l6-2m-3 6h5"/>',
}
function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">' +
    paths[name] +
    '</svg>'
  )
}
for (const name of ['sound', 'expand', 'pause']) $('#' + name).innerHTML = icon(name)
$('#tour .icon').innerHTML = icon('pin')
$('#help .icon').innerHTML = icon('gamepad')
const panel = $('#panel'),
  overlay = $('#overlay')
const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0
document.body.classList.toggle('touch', touch)
const keys = new Set(),
  pointers = new Map()
const input = { move: 0, jump: false, kick: false }
const clear = () => {
  keys.clear()
  pointers.clear()
  input.jump = false
  input.kick = false
  input.tap = false
  input.move = 0
  all('.pressed').forEach((el) => el.classList.remove('pressed'))
}
let unlocked = 0,
  stage = 0,
  completed = false
try {
  const save = JSON.parse(localStorage.getItem('ballhead-tour'))
  if (levels[save?.unlocked]) {
    stage = unlocked = save.unlocked
    completed = !!save.completed
  }
} catch {}
let game,
  view,
  clock = 0,
  paused = false,
  menu = '',
  prev = 0,
  lag = 0
function phase(value) {
  document.body.dataset.phase = value
}
function hud() {
  all('#score span').forEach((el, i) => (el.textContent = game.score[i]))
  all('.meter').forEach((bar, i) => {
    const size = game.players[i].energy
    Array.from(bar.children).forEach((seg, j) => seg.classList.toggle('on', j < size))
    bar.classList.toggle('charged', size === CHARGE)
  })
  $('[data-key="kick"]').classList.toggle('hot', game.players[0].energy === CHARGE)
}
function dialog(mode, title, html, close, action, handler) {
  clear()
  menu = mode
  paused = true
  for (const el of all('#game > :not(#overlay)')) el.inert = true
  panel.innerHTML =
    '<h1 id="heading">' +
    title +
    '</h1>' +
    html +
    (close ? '<button class="square" aria-label="Close">' + icon('close') + '</button>' : '') +
    (action ? '<button class="gold">' + action + '</button>' : '')
  overlay.hidden = false
  if (close) panel.querySelector('.square').onclick = close
  if (action) panel.querySelector('.gold').onclick = handler
  panel.querySelector('.gold, .active, .square')?.focus({ preventScroll: true })
}
function resume() {
  for (const el of all('#game > :not(#overlay)')) el.inert = false
  menu = ''
  paused = false
  overlay.hidden = true
  panel.innerHTML = ''
  clear()
}
async function select(index) {
  resume()
  stage = index
  phase('loading')
  game = new Match(stage, notify)
  $('#level').textContent = 'LEVEL ' + (stage + 1) + ' / 8'
  $('#venue').textContent = levels[stage][0]
  $('#rival').textContent = levels[stage][1]
  $('#callout').textContent = ''
  hud()
  try {
    await view.load(stage)
    phase('ready')
  } catch (err) {
    $('#loader').textContent = 'Reload to retry'
    console.error(err)
  }
}
function tour() {
  let html = '<div id="stages">'
  levels.forEach(([place, name], i) => {
    html +=
      '<button data-stage="' +
      i +
      '" class="' +
      (i === stage ? 'active' : '') +
      '" ' +
      (i > unlocked ? 'disabled' : '') +
      '><span class="number">' +
      (i < unlocked || completed ? '✓' : i + 1) +
      '</span><div><b>' +
      place +
      '</b><small>vs ' +
      name +
      '</small></div>' +
      (i > unlocked ? icon('lock') : '') +
      '</button>'
  })
  dialog('tour', 'World Tour', html + '</div><p>Beat each rival to unlock the next court.</p>', resume)
  all('[data-stage]').forEach((el) => (el.onclick = () => select(+el.dataset.stage)))
}
function controls(close = resume) {
  dialog(
    'help',
    'Controls',
    (touch
      ? '<div class="instructions"><p>Use the left and right arrows to move.</p><p>Tap ↑ to jump and the yellow boot to kick.</p></div>'
      : '<div class="instructions"><p><kbd>A</kbd> <kbd>D</kbd> or <kbd>←</kbd> <kbd>→</kbd> &nbsp; Move</p><p><kbd>W</kbd> or <kbd>↑</kbd> &nbsp; Jump</p><p><kbd>Space</kbd> &nbsp; Kick</p></div>') +
      '<p>Defend the left goal. Jump into the ball for a header, or kick up close to lob it.</p><p>Land six kicks to charge a power shot. Your next kick fires it automatically. Hit your rival in the head with it to leave them seeing stars for 3 seconds.</p><p>No parking in your goal box: stand still there for 3 seconds and a countdown starts. Get out before it ends, or roots hold you until your rival scores. If both players take root, the match is a draw.</p><p>First to 7 wins!</p>',
    close,
    'Got it',
    close,
  )
}
function pause() {
  if (!game || !['serve', 'live', 'goal'].includes(game.phase) || menu) return
  dialog(
    'pause',
    'Paused',
    '<p>' + levels[stage][0] + ' &nbsp; • &nbsp; ' + game.score.join(' – ') + '</p>',
    resume,
    'Resume',
    resume,
  )
  for (const [text, act] of [
    [
      'Controls',
      () =>
        controls(() => {
          menu = ''
          pause()
        }),
    ],
    ['Restart match', start],
    ['Leave match', () => select(stage)],
  ]) {
    const el = document.createElement('button')
    el.className = 'link'
    el.textContent = text
    el.onclick = act
    panel.append(el)
  }
}
function draw() {
  sound.play('loss')
  dialog(
    'result',
    'Draw!',
    '<p>You &nbsp; ' +
      game.score.join(' – ') +
      ' &nbsp; ' +
      levels[stage][1] +
      '</p><p>Both players took root. Win the rematch to advance.</p>',
    null,
    'Rematch',
    start,
  )
  const el = document.createElement('button')
  el.className = 'link'
  el.textContent = 'Back to court'
  el.onclick = () => select(stage)
  panel.append(el)
}
function result(win) {
  if (win === null) {
    // Let the second set of roots finish growing before the verdict.
    const match = game
    setTimeout(() => game === match && draw(), 1700)
    return
  }
  const champ = win && stage === 7
  if (win) {
    unlocked = Math.max(unlocked, Math.min(stage + 1, 7))
    completed ||= champ
    try {
      localStorage.setItem('ballhead-tour', JSON.stringify({ unlocked, completed }))
    } catch {}
  }
  sound.play(win ? 'win' : 'loss')
  dialog(
    'result',
    champ ? 'Champion!' : win ? 'You win!' : 'Defeat',
    '<p>You &nbsp; ' +
      game.score.join(' – ') +
      ' &nbsp; ' +
      levels[stage][1] +
      '</p><p>' +
      (champ
        ? 'You conquered all eight courts!'
        : win
          ? 'Next up, ' + levels[stage + 1][1] + ' at ' + levels[stage + 1][0] + '.'
          : 'Win the rematch to advance.') +
      '</p>',
    null,
    champ ? 'World Tour' : win ? 'Next court' : 'Rematch',
    () => (champ ? select(0).then(tour) : win ? select(stage + 1) : start()),
  )
  if (champ) panel.insertAdjacentHTML('afterbegin', '<div class="trophy">' + icon('trophy') + '</div>')
  const el = document.createElement('button')
  el.className = 'link'
  el.textContent = 'Back to court'
  el.onclick = () => select(stage)
  panel.append(el)
}
function notify(e, p) {
  if (e === 'end') {
    result(p)
    return
  }
  view.event(e, p, game.ball)
  sound.play(e)
  if (['kick', 'goal', 'power'].includes(e)) hud()
}
function start() {
  resume()
  game = new Match(stage, notify)
  game.reset()
  phase('play')
  hud()
  sound.enable()
  sound.play('click')
}
$('#start').onclick = start
$('#tour').onclick = tour
$('#help').onclick = () => controls()
$('#pause').onclick = pause
$('#sound').onclick = () => {
  sound.muted = !sound.muted
  sound.enable()
  $('#sound').innerHTML = icon(sound.muted ? 'mute' : 'sound')
  $('#sound').setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound')
}
$('#expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    $('#expand').hidden = true
  }
}
if (!document.fullscreenEnabled) $('#expand').hidden = true
document.addEventListener('fullscreenchange', () => {
  $('#expand').innerHTML = icon(document.fullscreenElement ? 'collapse' : 'expand')
  $('#expand').setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen')
})
const mapping = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ArrowUp: 'jump',
  KeyW: 'jump',
  Space: 'kick',
  KeyK: 'kick',
}
function update() {
  const held = new Set([...keys].map((k) => mapping[k]).concat([...pointers.values()]))
  input.move = Number(held.has('right')) - Number(held.has('left'))
  input.kick = held.has('kick')
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (e.repeat) return
    if (menu) panel.querySelector('.square')?.click()
    else pause()
    return
  }
  if (menu || !game) return
  if (
    game.phase === 'ready' &&
    ['Enter', 'Space'].includes(e.code) &&
    !e.repeat &&
    document.activeElement.tagName !== 'BUTTON'
  ) {
    e.preventDefault()
    start()
    return
  }
  if (!mapping[e.code] || document.body.dataset.phase !== 'play') return
  e.preventDefault()
  if (e.repeat) return
  keys.add(e.code)
  update()
  if (mapping[e.code] === 'kick') input.tap = true
  if (mapping[e.code] === 'jump') input.jump = true
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  update()
})
for (const el of all('[data-key]')) {
  const key = el.dataset.key
  el.innerHTML = icon(key)
  el.onpointerdown = (e) => {
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, key)
    el.classList.add('pressed')
    update()
    if (key === 'kick') input.tap = true
    if (key === 'jump') input.jump = true
  }
  el.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId)
    el.classList.remove('pressed')
    update()
  }
}
window.addEventListener('blur', () => {
  clear()
  pause()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
window.addEventListener('resize', () => {
  if (view) {
    view.resize()
    if (paused) view.draw(game, clock, 0)
  }
})
function frame(ms) {
  let dt = Math.min(0.08, (ms - prev) * 0.001)
  prev = ms
  if (!paused && document.body.dataset.phase !== 'loading') {
    clock += dt
    lag += dt * view.timeScale
    while (lag >= STEP) {
      game.step(STEP, input)
      lag -= STEP
    }
    const label =
      game.phase === 'goal'
        ? game.ball.x > 0
          ? 'GOAL!'
          : levels[stage][1].toUpperCase() + ' SCORES!'
        : game.phase === 'serve'
          ? 'READY?'
          : ''
    if ($('#callout').textContent !== label) $('#callout').textContent = label
    view.draw(game, clock, dt)
  }
  requestAnimationFrame(frame)
}
try {
  view = new View($('#field'))
  await select(stage)
  requestAnimationFrame(frame)
} catch (err) {
  $('#loader').textContent = 'Enable WebGL 2 to play'
  console.error(err)
}
