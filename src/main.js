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
  left: '<path d="M15.5 5.5L8 12l7.5 6.5z" fill="currentColor" stroke-width="3"/>',
  right: '<path d="M8.5 5.5L16 12l-7.5 6.5z" fill="currentColor" stroke-width="3"/>',
  jump: '<path d="M5.5 14L12 6.5l6.5 7.5z" fill="currentColor" stroke-width="3"/><path d="M7.5 19h9" stroke-width="2.6"/>',
  // a ball struck up and over on a high arc
  lob: '<path d="M6.6 14.4Q11.6 -3.4 18.3 10.6" stroke-width="2.6"/><path d="M19.8 13.7l.4-5.4-4.8 2.2z" fill="currentColor" stroke-width="1.6"/><circle cx="5.3" cy="18" r="4.1" fill="currentColor" stroke="none"/><path d="M5.3 16.2l1.75 1.27-.67 2.05H4.22l-.67-2.05z" fill="#14213f" stroke="none"/>',
  kick: '<path d="M2.8 16.2c-.3-2.6 0-5 .7-6.9.2-.6.8-1 1.4-1h3.6c.6 0 1 .3 1.3.8l.5.9c1.2 1.7 3.2 2.6 5.8 3l2.4.4c2.1.4 3.3 1.6 3.3 3.3 0 1-.8 1.8-1.8 1.8H4.4c-.8 0-1.5-.6-1.6-1.3z" fill="currentColor" stroke="currentColor" stroke-width="1.2"/><path d="M3 15.9h19" stroke="#14213f" stroke-width="1.3"/><path d="M10.4 10.2l1.8-1M11.8 11.4l1.7-1.1M13.4 12.3l1.6-1.1" stroke="#14213f" stroke-width="1.15"/><path d="M4.7 13.7c2.6-.4 5.3 0 8 1" stroke="#14213f" stroke-width="1.3"/><path d="M5 19.1v1.6M8.1 19.1v1.6M13.3 19.1v1.6M16.6 19.1v1.6M19.8 19v1.5" stroke-width="2.2"/>',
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
const input = { move: 0, jump: false, kick: false, lob: false }
const clear = () => {
  keys.clear()
  pointers.clear()
  input.jump = false
  input.kick = false
  input.tap = false
  input.lob = false
  input.chip = false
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
  for (const b of all('[data-key="kick"], [data-key="lob"]')) b.classList.toggle('hot', game.players[0].energy === CHARGE)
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
      ? '<div class="instructions"><p>Left thumb: ◀ ▶ to move.</p><p>Right thumb: ▲ to jump, the arc to lob and the boot to kick low. Slide between them without lifting.</p></div>'
      : '<div class="instructions"><p><kbd>A</kbd> <kbd>D</kbd> or <kbd>←</kbd> <kbd>→</kbd> &nbsp; Move</p><p><kbd>W</kbd> or <kbd>↑</kbd> &nbsp; Jump</p><p><kbd>Space</kbd> or <kbd>K</kbd> &nbsp; Kick low</p><p><kbd>S</kbd> <kbd>↓</kbd> or <kbd>L</kbd> &nbsp; Lob</p></div>') +
      '<p>Defend the left goal. A low kick skims the turf and slips under a rival who jumps. A lob always peaks at crossbar height: chip it over a rival, or drop it under the bar from around halfway. Jump into the ball for a header.</p><p>Land six kicks to charge a power shot. Your next kick, either kind, fires it. Hit your rival in the head with it to leave them seeing stars for 3 seconds.</p><p>No parking in your goal box: stand still there for 3 seconds and a countdown starts. Get out before it ends, or roots hold you until your rival scores. If both players take root, the match is a draw.</p><p>First to 7 wins!</p>',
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
  landscape()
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
  KeyS: 'lob',
  ArrowDown: 'lob',
  KeyL: 'lob',
}
function update() {
  const held = new Set([...keys].map((k) => mapping[k]).concat([...pointers.values()].flat()))
  input.move = Number(held.has('right')) - Number(held.has('left'))
  input.kick = held.has('kick')
  input.lob = held.has('lob')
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
  if (mapping[e.code] === 'lob') input.chip = true
  if (mapping[e.code] === 'jump') input.jump = true
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  update()
})
for (const el of all('[data-key]')) el.innerHTML = icon(el.dataset.key)
// Touch: each finger holds a set of keys. A thumb can slide between the bubbles of a pad without lifting,
// and the gap between two bubbles presses both at once.
function press(id, held) {
  const before = pointers.get(id) || []
  if (held.includes('jump') && !before.includes('jump')) input.jump = true
  if (held.includes('kick') && !before.includes('kick')) input.tap = true
  if (held.includes('lob') && !before.includes('lob')) input.chip = true
  if (held.length) pointers.set(id, held)
  else pointers.delete(id)
  const down = new Set([...pointers.values()].flat())
  for (const b of all('[data-key]')) b.classList.toggle('pressed', down.has(b.dataset.key))
  update()
}
function aim(pad, e) {
  const hit = []
  let near = null,
    best = Infinity
  for (const b of pad.querySelectorAll('button')) {
    const r = b.getBoundingClientRect(),
      pad = r.width * 0.2
    const dx = e.clientX - (r.left + r.right) / 2,
      dy = e.clientY - (r.top + r.bottom) / 2
    if (e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad)
      hit.push(b.dataset.key)
    if (dx * dx + dy * dy < best) [best, near] = [dx * dx + dy * dy, b.dataset.key]
  }
  // inside the pad's gaps, the closest bubble wins
  return hit.length ? hit : [near]
}
for (const pad of all('.pad')) {
  pad.onpointerdown = (e) => {
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    press(e.pointerId, aim(pad, e))
  }
  pad.onpointermove = (e) => {
    if (pointers.has(e.pointerId)) press(e.pointerId, aim(pad, e))
  }
  pad.onlostpointercapture = (e) => press(e.pointerId, [])
}
// Phones play in landscape: portrait shows the rotate screen and pauses the match.
const portrait = matchMedia('(orientation: portrait)')
portrait.addEventListener('change', () => {
  if (!touch || !portrait.matches) return
  clear()
  pause()
})
async function landscape() {
  if (!touch) return
  try {
    if (document.fullscreenEnabled && !document.fullscreenElement)
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    await screen.orientation?.lock?.('landscape')
  } catch {
    // iOS Safari and desktop browsers refuse; the rotate screen covers portrait instead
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
    view.resizeSoon()
    if (paused) view.draw(game, clock, 0)
  }
})
// Phones with 120 Hz screens draw at 60 fps: it plays the same (the physics runs at a fixed 120 Hz either
// way) and halves the GPU's work, the battery drain and the heat. A refresh is skipped only when it comes
// sooner than a 60 fps frame is due, so a phone that slows down (when it warms up, say) still draws every
// frame it can instead of dropping to 40 fps. Slower screens, 90 Hz included, draw every refresh.
const pace = { gaps: new Float32Array(60), n: 0, last: 0, drawn: 0, wait: 0 }
function paced(ms) {
  if (!view.mobile) return true
  const gap = ms - pace.last
  pace.last = ms
  if (gap > 0 && gap < 50) pace.gaps[pace.n++ % 60] = gap
  // the refresh interval is the shortest gap the screen keeps giving, skipped refreshes included
  if (pace.n >= 60 && pace.n % 60 === 0) {
    const refresh = [...pace.gaps].sort((a, b) => a - b)[6]
    pace.wait = refresh < 10 ? 1000 / 60 - refresh / 2 : 0
  }
  if (ms - pace.drawn < pace.wait) return false
  pace.drawn = ms
  return true
}
function frame(ms) {
  if (!paced(ms)) {
    requestAnimationFrame(frame)
    return
  }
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
