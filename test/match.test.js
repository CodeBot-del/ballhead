import test from 'node:test'
import assert from 'node:assert/strict'
import { Match, STEP, GOAL, BAR, R, CHARGE, DAZE, levels } from '../src/match.js'

const still = { move: 0, jump: false, kick: false, lob: false, wait: 99 }

function live(index = 0, notify) {
  const g = new Match(index, notify)
  g.reset()
  advance(g, 0.75)
  return g
}
function advance(g, seconds, controls = { move: 0 }) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) g.step(STEP, controls)
}
function score(g, side) {
  Object.assign(g.ball, { x: side * (GOAL - 0.01), y: 1, vx: side * 7, vy: 0 })
  advance(g, STEP)
  assert.equal(g.phase, 'goal')
  advance(g, 2.2)
}
test('a match ends exactly once at seven and freezes until reset', () => {
  for (const side of [1, -1]) {
    const results = []
    const g = live(3, (event, outcome) => {
      if (event === 'end') results.push(outcome)
    })
    for (let k = 0; k < 6; k++) {
      score(g, side)
      score(g, -side)
      assert.equal(g.phase, 'live')
    }
    score(g, side)
    advance(g, 5)
    assert.equal(g.phase, 'over')
    assert.deepEqual(g.score, side > 0 ? [7, 6] : [6, 7])
    assert.deepEqual(results, [side === 1])
  }
})
test('crossbar rebounds and a high shot cannot score', () => {
  const g = live()
  Object.assign(g.ball, { x: GOAL - 0.66, y: BAR, vx: 13, vy: 0 })
  advance(g, STEP)
  assert.ok(g.ball.vx < 0)
  Object.assign(g.ball, { x: GOAL - 0.01, y: BAR + 1, vx: 13, vy: 0 })
  advance(g, STEP)
  assert.ok(g.ball.vx < 0)
  assert.deepEqual(g.score, [0, 0])
})
test('a head deflects a descending ball toward the opponent', () => {
  const g = live()
  Object.assign(g.ball, { x: g.players[0].x + 0.2, y: 3.79, vx: 0, vy: -6 })
  advance(g, 0.03)
  assert.ok(g.ball.vy > 0 && g.ball.vx > 0)
})
test('a tap swings, a miss saves the charge, and six hits arm one power shot', () => {
  const g = live(),
    p = g.players[0]
  g.ai = { move: 0, jump: false, kick: false, wait: 99 }
  g.players[1].x = 7
  assert.equal(CHARGE, 6)
  for (let k = 0; k <= CHARGE; k++) {
    Object.assign(g.ball, { x: p.x + 1.43, y: 0.55, vx: 0, vy: 0 })
    advance(g, 0.07, { move: 0, tap: true })
    assert.equal(p.energy, (k + 1) % (CHARGE + 1))
    assert.equal(g.ball.hot > 0, k === CHARGE)
    advance(g, 0.38)
  }
})
test('a lob peaks at crossbar height wherever it is struck, then drops; a drive stays low', () => {
  for (const [y, style] of [[0.55, 'chip'], [1.4, 'chip'], [0.55, 'tap'], [1.4, 'tap']]) {
    const g = live(),
      p = g.players[0]
    g.ai = { ...still }
    Object.assign(p, { x: -6 })
    Object.assign(g.players[1], { x: 7.4 })
    Object.assign(g.ball, { x: p.x + 1.45, y, vx: 0, vy: 0 })
    g.step(STEP, { move: 0, [style]: true })
    // the boot meets the ball a few steps into the swing
    while (g.ball.vx <= 0) g.step(STEP, { move: 0 })
    let peak = 0,
      at = 0
    for (let k = 0; k < 120 && g.ball.vx > 0; k++) {
      g.step(STEP, { move: 0 })
      if (g.ball.y > peak) [peak, at] = [g.ball.y, g.ball.x - p.x]
    }
    if (style === 'chip') {
      assert.ok(Math.abs(peak - BAR) < 0.15, 'lob peak ' + peak)
      assert.ok(at > 5 && at < 7.5, 'lob peaks ' + at + ' m out')
    } else assert.ok(peak < 1.5, 'drive peak ' + peak)
  }
})
test('a lob struck nine to twelve metres out comes down under the bar', () => {
  for (const d of [9.2, 10.5, 11.8]) {
    const g = live(),
      p = g.players[0]
    g.ai = { ...still }
    Object.assign(p, { x: GOAL - d })
    Object.assign(g.ball, { x: p.x + 1.45, y: R, vx: 0, vy: 0 })
    g.step(STEP, { move: 0, chip: true })
    while (g.ball.vx <= 0) g.step(STEP, { move: 0 })
    // follow it until just before the keeper, then project the last stretch to the goal line
    while (g.ball.x < GOAL - 2.2) g.step(STEP, { move: 0 })
    const b = g.ball,
      t = (GOAL - b.x) / b.vx,
      y = b.y + b.vy * t - 11 * t * t
    assert.ok(b.vy < 0 && y > R && y < BAR - 0.3, d + ' m: crosses at ' + y)
  }
})
test('a drive fired straight back at a player who just touched the ball still hits them', () => {
  const events = []
  const g = live(7, (e, who) => events.push([e, who?.s]))
  const [p, rival] = g.players
  g.ai = { ...still }
  Object.assign(p, { x: 2 })
  Object.assign(rival, { x: 4.6 })
  Object.assign(g.ball, { x: p.x + 1.1, y: R, vx: 0, vy: 0 })
  g.step(STEP, { move: 0, tap: true })
  while (g.ball.vx <= 0) g.step(STEP, { move: 0 })
  rival.hit = 0.115 // as if the rival had touched it a moment ago
  advance(g, 0.15)
  assert.ok(events.some(([e, s]) => e === 'bump' && s === -1))
  assert.ok(g.ball.vx < 0)
})
test('a charged miss retains power', () => {
  const g = live()
  g.players[0].energy = CHARGE
  advance(g, 0.3, { move: 0, kick: true })
  assert.equal(g.players[0].energy, CHARGE)
})
test('the goal is tall enough to score over a standing player', () => {
  const g = live()
  const keeper = g.players[1]
  g.ai = { move: 0, jump: false, kick: false, wait: 99 }
  Object.assign(keeper, { x: GOAL - 1.2, vx: 0 })
  Object.assign(g.ball, { x: keeper.x - 2.5, y: 4.4, vx: 14, vy: 0 })
  advance(g, 0.3)
  assert.deepEqual(g.score, [1, 0])
})
test('a power shot to the head leaves the other player dizzy for a while', () => {
  const events = []
  const g = live(0, (e) => events.push(e))
  const [p, rival] = g.players
  g.ai = { move: 0, jump: false, kick: false, wait: 99 }
  Object.assign(p, { x: -1, energy: CHARGE })
  Object.assign(rival, { x: 2.6, vx: 0 })
  Object.assign(g.ball, { x: p.x + 1.2, y: 0.9, vx: 0, vy: 0 })
  advance(g, 0.07, { move: 0, tap: true })
  assert.ok(g.ball.hot > 0)
  advance(g, 0.3)
  assert.ok(events.includes('daze'))
  assert.ok(rival.dizzy > 0)
  // Dazed: commands are ignored until it wears off.
  const x = rival.x
  g.ai = { move: -1, jump: true, kick: true, wait: 99 }
  advance(g, 1)
  assert.equal(rival.x, x)
  assert.equal(rival.y, 0)
  advance(g, DAZE)
  assert.equal(rival.dizzy, 0)
  assert.ok(events.includes('wake'))
  advance(g, 0.5)
  assert.ok(rival.x < x)
})
test('an unattended ball keeps rolling', () => {
  const g = live()
  Object.assign(g.ball, { x: -6.5, y: R, vx: -0.01, vy: 0 })
  advance(g, 1.1)
  assert.deepEqual(g.score, [0, 1])
})
test('every opponent can finish a full game against a moving player', () => {
  const original = Math.random
  let seed = 320
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  try {
    for (let i = 0; i < levels.length; i++) {
      const g = live(i)
      for (let k = 0; k < 120 * 600 && g.phase !== 'over'; k++) {
        const p = g.players[0],
          b = g.ball
        g.step(STEP, {
          move: Math.sign(b.x - p.x - 1.25),
          kick: true,
          jump: b.y > 3 && Math.abs(b.x - p.x) < 1.8,
        })
        assert.ok(Number.isFinite(b.x + b.y))
      }
      assert.equal(g.phase, 'over')
      assert.equal(Math.max(...g.score), 7)
    }
  } finally {
    Math.random = original
  }
})
test('standing still in your own box starts a countdown, then roots you until the opponent scores', () => {
  const events = []
  const g = live(0, (e) => events.push(e))
  const p = g.players[0]
  advance(g, 0.4, { move: -1 })
  Object.assign(p, { x: -7, vx: 0 })
  // keep the ball out of play so nothing interrupts
  const park = () => Object.assign(g.ball, { x: 0, y: 4, vx: 0, vy: 0 })
  for (let k = 0; k < 120 * 2.9; k++) (park(), g.step(STEP, { move: 0 }))
  assert.equal(p.warn, 0)
  for (let k = 0; k < 120 * 0.2; k++) (park(), g.step(STEP, { move: 0 }))
  assert.ok(p.warn > 2.5 && events.includes('warn'))
  for (let k = 0; k < 120 * 3.1; k++) (park(), g.step(STEP, { move: 0 }))
  assert.ok(p.rooted && events.includes('root'))
  assert.equal(events.filter((e) => e === 'tick').length, 2)
  const x = p.x
  for (let k = 0; k < 60; k++) (park(), g.step(STEP, { move: 1, jump: true }))
  assert.equal(p.x, x)
  assert.equal(p.y, 0)
  score(g, 1) // our own goal does not free us
  assert.ok(g.players[0].rooted && g.players[0].x === x)
  score(g, -1)
  assert.ok(!g.players[0].rooted && events.includes('unroot'))
})
test('walking out of the box cancels the countdown', () => {
  const g = live()
  const p = g.players[0]
  Object.assign(p, { x: -7, vx: 0 })
  for (let k = 0; k < 120 * 3.5; k++) (Object.assign(g.ball, { x: 0, y: 4, vx: 0, vy: 0 }), g.step(STEP, { move: 0 }))
  assert.ok(p.warn > 0)
  advance(g, 0.5, { move: 1 })
  assert.equal(p.warn, 0)
  assert.ok(!p.rooted)
})
test('when both players are rooted the match ends as a draw', () => {
  const results = []
  const g = live(0, (e, outcome) => e === 'end' && results.push(outcome))
  g.players[1].rooted = true
  g.players[0].x = -7
  for (let k = 0; k < 120 * 7; k++) (Object.assign(g.ball, { x: 0, y: 4, vx: 0, vy: 0 }), g.step(STEP, { move: 0 }))
  assert.equal(g.phase, 'over')
  assert.deepEqual(results, [null])
})
