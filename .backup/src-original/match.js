// Units are metres and seconds. Physics runs independently of rendering.
export const STEP = 1 / 120,
  R = 0.52,
  GOAL = 8.08,
  BAR = 2.93,
  CEILING = 5.72
export const levels = [
  ['Palm Beach', 'Kai', 'coast', '#169fec', '#fff9bd', '#ffcb79'],
  ['Canyon Creek', 'Flint', 'desert', '#358fe6', '#ffedbd', '#ea8950'],
  ['Alpine Park', 'Nova', 'alps', '#4694fe', '#fffadf', '#81d64b'],
  ['Harbor Lights', 'Rio', 'city', '#553da2', '#ff936f', '#4272a8'],
  ['Frost Lake', 'Blitz', 'snow', '#428bbc', '#ffdff8', '#c0e5ff'],
  ['Sakura Hills', 'Mika', 'japan', '#e889a8', '#fff9c3', '#85cf79'],
  ['Lava Island', 'Zuko', 'volcano', '#573579', '#ff9952', '#a1524a'],
  ['Crown Arena', 'Rex', 'stadium', '#151849', '#8654dc', '#2eac79'],
]
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const rand = () => Math.random() * 2 - 1
function player(s, energy) {
  return {
    s,
    x: -s * 4.05,
    y: 0,
    vx: 0,
    vy: 0,
    kick: 0,
    cool: 0,
    buffer: 0,
    hit: 0,
    flash: 0,
    energy,
    power: false,
    run: 0,
    squish: 0,
  }
}
export class Match {
  constructor(level = 0, notify = () => {}) {
    this.level = level
    this.notify = notify
    this.score = [0, 0]
    this.reset()
    this.phase = 'ready'
  }
  reset() {
    this.players = [player(1, this.players?.[0].energy ?? 0), player(-1, this.players?.[1].energy ?? 0)]
    this.ball = { x: 0, y: 4.6, vx: rand() * 1.35, vy: 0, rotation: 0, spin: 0, hot: 0 }
    this.ai = { move: 0, jump: false, kick: false, wait: 0.24 }
    this.phase = 'serve'
    this.time = 0.72
  }
  cpu(dt) {
    const ai = this.ai,
      b = this.ball,
      p = this.players[1],
      skill = this.level / 7
    ai.wait -= dt
    if (ai.wait > 0) return ai
    ai.wait = (0.23 - 0.162 * skill) * (1 + 0.3 * rand())
    const horizon = 0.11 + skill * 0.25
    const danger = b.vx > 1 && b.x < 6
    let intercept = b.x + b.vx * horizon + rand() * (1.08 - 0.94 * skill)
    let target = intercept + 1.1
    if (intercept < -2.8 && b.vx < 0) target = 2.8 + skill
    if (danger && b.y > 3.2) target = Math.max(target, 3.8 + 2 * skill)
    if (b.x > p.x + 0.45) target = 7.5
    target = clamp(target, -2.6 - 1.5 * skill, 7.45)
    ai.move = Math.abs(target - p.x) < 0.36 ? 0 : Math.sign(target - p.x)
    let dx = p.x - b.x
    const futureY = b.y + 0.16 * b.vy - 0.36
    ai.jump =
      p.y === 0 && futureY > 2.45 && Math.abs(dx - 0.17 * b.vx) < 2.02 && Math.random() < 0.26 + 0.69 * skill
    ai.kick = dx > -0.24 && dx < 2.28 + skill * 0.2 && b.y - p.y < 1.7 && Math.random() < 0.53 + 0.46 * skill
    return ai
  }
  step(dt, input) {
    const b = this.ball
    if (this.phase === 'ready' || this.phase === 'over') return
    if (this.phase !== 'live') {
      if (this.phase === 'goal') {
        for (const p of this.players) {
          p.y = Math.max(0, p.y + dt * (p.vy -= 29 * dt))
          if (!p.y) p.vy = 0
          p.vx *= 0.87
          p.kick = Math.max(0, p.kick - dt)
        }
        b.y += dt * (b.vy -= 22 * dt)
        if (b.y < R) {
          b.y = R
          b.vy = Math.abs(b.vy) * 0.38
        }
        b.rotation += dt * b.spin
        b.spin *= 0.975
        b.hot = 0
      }
      this.time -= dt
      if (this.time <= 0) {
        if (this.phase === 'goal') {
          if (this.score.includes(7)) {
            this.phase = 'over'
            this.notify('end', this.score[0] === 7)
          } else this.reset()
        } else {
          this.phase = 'live'
          this.notify('whistle')
        }
      }
      return
    }
    const skill = this.level / 7
    for (const [i, p] of this.players.entries()) {
      const cmd = i ? this.cpu(dt) : input
      for (const k of ['cool', 'hit', 'flash', 'kick', 'buffer', 'squish']) p[k] = Math.max(0, p[k] - dt)
      const speed = i ? 3.2 + skill * 3.95 : 7.1
      p.vx += clamp(cmd.move * speed - p.vx, -dt * 49, dt * 49)
      p.x = clamp(p.x + dt * p.vx, -7.47, 7.47)
      p.run += Math.abs(p.vx) * dt * 2.8
      if (cmd.jump) {
        p.buffer = 0.13
        cmd.jump = false
      }
      if (!p.y && p.buffer) {
        p.buffer = 0
        p.vy = i ? 10.2 + 1.75 * skill : 12
        this.notify('jump', p)
      }
      if ((cmd.kick || cmd.tap) && !p.cool) {
        cmd.tap = false
        p.kick = 0.285
        p.cool = 0.41
        p.power = p.energy >= 3
        this.notify('swing', p)
      }
      p.vy -= 29 * dt
      p.y += p.vy * dt
      if (p.y < 0) {
        if (p.vy < -3) {
          p.squish = 0.16
          this.notify('land', p)
        }
        p.y = p.vy = 0
      }
    }
    const [a, c] = this.players
    const gap = 1.84 - 0.49 * clamp(Math.abs(a.y - c.y) - 0.65, 0, 1)
    if (c.x - a.x < gap) {
      a.x = clamp((a.x + c.x - gap) / 2, -7.47, 7.47 - gap)
      c.x = a.x + gap
    }
    b.vy -= 22 * dt
    b.vx *= 1 - 0.065 * dt
    b.x += b.vx * dt
    b.y += b.vy * dt
    b.rotation += b.spin * dt
    b.hot = Math.max(0, b.hot - dt)
    if (b.y < R) {
      if (b.vy < -2) this.notify('bounce', b)
      b.y = R
      b.vy = Math.abs(b.vy) * 0.715
      if (b.vy < 1.55) b.vy = 0
      // Preserve a slow roll if both strikers leave the ball behind.
      b.vx = b.vy ? b.vx * 0.98 : Math.sign(b.vx || 1) * Math.max(1.85, Math.abs(b.vx) * 0.996)
      b.spin = -b.vx / R
    }
    if (b.y > CEILING) {
      b.y = CEILING
      b.vy = -Math.abs(b.vy) * 0.68
    }
    for (const s of [-1, 1]) {
      const dx = b.x - s * GOAL,
        dy = b.y - BAR,
        d = Math.hypot(dx, dy)
      if (d < R + 0.095) {
        const nx = dx / (d || 1),
          ny = dy / (d || 1)
        b.x = s * GOAL + nx * (R + 0.1)
        b.y = BAR + ny * (R + 0.1)
        const v = nx * b.vx + ny * b.vy
        if (v < 0) {
          b.vx -= 1.85 * v * nx
          b.vy -= 1.85 * v * ny
          this.notify('post', b)
        }
      }
      if (s * b.x > GOAL && b.y < BAR) {
        const who = s === 1 ? 0 : 1
        this.score[who]++
        this.phase = 'goal'
        this.time = 1.42
        b.x = s * (GOAL + 0.56)
        b.y = Math.max(R, b.y - 0.25)
        b.vy = 1.4
        b.vx = 0
        this.notify('goal', who)
        return
      }
      if (s * b.x > GOAL && b.y >= BAR) {
        b.x = s * GOAL
        b.vx = -s * Math.max(3, Math.abs(b.vx) * 0.82)
      }
    }
    // Prioritize a timed strike over a passive body deflection.
    for (const p of this.players) {
      const s = p.s,
        dx = (b.x - p.x) * s,
        dy = b.y - p.y
      if (p.hit || dx < -0.32 || dx > 1.99 || dy < -0.32 || dy > 1.53 || p.kick < 0.065 || p.kick > 0.258)
        continue
      b.vx = s * (p.power ? 19.5 : 11.6 + (p === a ? 1.6 : skill * 2) + Math.max(0, s * p.vx) * 0.34)
      b.vy = p.power ? 5.4 : p.y > 0.22 ? 2.8 : dx < 1.13 ? 10.7 : 7.3
      b.hot = p.power ? 0.68 : 0
      p.energy = p.power ? 0 : p.energy + 1
      p.kick = 0.06
      this.strike(p, p.power ? 'power' : 'kick')
      return
    }
    for (const p of this.players) {
      if (p.hit) continue
      for (const [h, r] of [
        [2.27, 1.01],
        [1, 0.53],
        [0.34, 0.47],
      ]) {
        const dx = b.x - p.x,
          dy = b.y - p.y - h,
          d = Math.hypot(dx, dy)
        if (d >= R + r) continue
        const nx = dx / (d || 1),
          ny = dy / (d || 1)
        const approach = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny
        b.x = p.x + nx * (R + r)
        b.y = clamp(p.y + h + ny * (R + r), R, CEILING)
        if (approach < 0) {
          b.vx -= 1.58 * approach * nx
          b.vy -= 1.55 * approach * ny
          if (h > 2) {
            const push = nx * p.s > -0.24 ? p.s : -p.s
            b.vx = push * clamp(Math.abs(b.vx) + 2.2 + Math.abs(p.vx) * 0.48, 4, 14.8)
            b.vy = clamp(b.vy + 2, ny > -0.2 ? 3 : -7, 11)
            this.strike(p, 'head')
          } else {
            b.vx = Math.sign(nx || p.s) * clamp(Math.abs(b.vx), 2, 9)
            b.vy = Math.max(2.3, b.vy)
            this.strike(p, 'bump')
          }
        }
        break
      }
    }
  }
  strike(p, type) {
    p.hit = 0.115
    p.flash = 0.17
    this.ball.spin = -this.ball.vx * 1.55
    this.notify(type, p)
  }
}
