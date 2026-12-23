// Units are metres and seconds. Physics runs independently of rendering.
export const STEP = 1 / 120,
  R = 0.52,
  GOAL = 8.08,
  // The crossbar clears a standing player's head, so a high ball can beat a keeper who will not jump.
  BAR = 5,
  CEILING = 6.55,
  // Foot kicks needed to charge a power shot, and how long a power shot to the head leaves a player dazed.
  CHARGE = 6,
  DAZE = 3,
  // Inner edge of each goal box, and how long a player may stand still in their own box.
  BOX = GOAL - 2.17,
  IDLE = 3,
  WARN = 3,
  // A lob always peaks at crossbar height, whatever height it was struck from, then drops: struck nine to
  // twelve metres out it falls under the bar. A drive skims the turf and only a jump lets it under you.
  LOB = 8.6,
  DRIVE = 12.4
// How much gentler than its level each early rival plays, so a new player wins the first courts and the
// difficulty climbs from there. An eased rival reacts later, runs slower, aims looser, jumps and kicks less,
// and shoots and heads the ball more softly. Only the final court plays at its full level.
export const EASE = [1.6, 1, 0.65, 0.6, 0.45, 0.25, 0.12]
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
    idle: 0,
    warn: 0,
    rooted: false,
    dizzy: 0,
    lob: false,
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
    const old = this.players
    this.players = [player(1, old?.[0].energy ?? 0), player(-1, old?.[1].energy ?? 0)]
    // Roots outlast a kickoff: a rooted player stays where they were caught.
    for (const [i, p] of (old || []).entries())
      if (p.rooted) Object.assign(this.players[i], { rooted: true, x: p.x })
    this.ball = { x: 0, y: 4.6, vx: rand() * 1.35, vy: 0, rotation: 0, spin: 0, hot: 0, owner: 0 }
    this.ai = { move: 0, jump: false, kick: false, lob: false, wait: 0.24 }
    this.phase = 'serve'
    this.time = 0.72
  }
  cpu(dt) {
    const ai = this.ai,
      b = this.ball,
      p = this.players[1],
      skill = this.level / 7,
      ease = EASE[this.level] ?? 0
    ai.wait -= dt
    if (ai.wait > 0) return ai
    ai.wait = (0.23 - 0.162 * skill) * (1 + 0.3 * rand()) * (1 + ease)
    const horizon = 0.11 + skill * 0.25
    const danger = b.vx > 1 && b.x < 6
    let intercept = b.x + b.vx * horizon + rand() * (1.08 - 0.94 * skill + ease * 0.9)
    let target = intercept + 1.1
    if (intercept < -2.8 && b.vx < 0) target = 2.8 + skill
    if (danger && b.y > 2.8) target = Math.max(target, 4.7 + 1.5 * skill)
    if (b.x > p.x + 0.45) target = 7.5
    target = clamp(target, -2.6 - 1.5 * skill, 7.45)
    // Step out of the box before the roots take hold.
    if (p.warn || p.idle > IDLE - 0.6) target = Math.min(target, BOX - 1.3)
    ai.move = Math.abs(target - p.x) < 0.36 ? 0 : Math.sign(target - p.x)
    let dx = p.x - b.x
    const futureY = b.y + 0.16 * b.vy - 0.36
    // Keeper reflex: a high ball dropping toward the (tall) goal is worth leaving the ground for.
    const save = danger && futureY > 3 && futureY < BAR + 0.6 && Math.abs(dx - 0.2 * b.vx) < 2.6
    ai.jump =
      p.y === 0 &&
      futureY > 2.45 &&
      Math.abs(dx - 0.17 * b.vx) < (save ? 2.6 : 2.02) &&
      Math.random() < (save ? 0.62 + 0.35 * skill : 0.26 + 0.69 * skill) * (1 - ease * 0.5)
    const kick = dx > -0.24 && dx < 2.28 + skill * 0.2 && b.y - p.y < 1.7 && Math.random() < (0.53 + 0.46 * skill) * (1 - ease * 0.45)
    // Lob over a striker planted close in front, or drop one into the far goal while its keeper is upfield;
    // otherwise drive it low, which also beats a striker who has jumped.
    const h = this.players[0],
      blocked = h.x < p.x && p.x - h.x < 3 && h.y < 0.4,
      deep = p.x + GOAL > 9 && p.x + GOAL < 12 && h.x > 3 - GOAL
    ai.lob = kick && (blocked || deep) && Math.random() < 0.3 + 0.6 * skill
    ai.kick = kick && !ai.lob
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
      p.cool = Math.max(0, p.cool - dt)
      p.hit = Math.max(0, p.hit - dt)
      p.flash = Math.max(0, p.flash - dt)
      p.kick = Math.max(0, p.kick - dt)
      p.buffer = Math.max(0, p.buffer - dt)
      p.squish = Math.max(0, p.squish - dt)
      if (p.dizzy && !(p.dizzy = Math.max(0, p.dizzy - dt))) this.notify('wake', p)
      // A dazed player wobbles on the spot: no running, jumping or kicking.
      const stuck = p.rooted || p.dizzy > 0
      const speed = i ? (3.2 + skill * 3.95) * (1 - (EASE[this.level] ?? 0) * 0.16) : 7.1
      const move = stuck ? 0 : cmd.move
      p.vx += clamp(move * speed - p.vx, -dt * 49, dt * 49)
      p.x = clamp(p.x + dt * p.vx, -7.47, 7.47)
      p.run += Math.abs(p.vx) * dt * 2.8
      if (cmd.jump) {
        p.buffer = 0.13
        cmd.jump = false
      }
      if (stuck) p.buffer = 0
      if (!p.y && p.buffer) {
        p.buffer = 0
        p.vy = i ? 10.2 + 1.75 * skill : 12
        this.notify('jump', p)
      }
      const lob = cmd.lob || cmd.chip
      if ((cmd.kick || cmd.tap || lob) && !p.cool && !p.dizzy) {
        cmd.tap = cmd.chip = false
        p.lob = !!lob
        p.kick = 0.285
        p.cool = 0.41
        p.power = p.energy >= CHARGE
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
      if (this.camp(p, move, dt)) return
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
        // A goal frees the scorer's opponent from their roots.
        const freed = this.players[1 - who]
        if (freed.rooted) {
          freed.rooted = false
          this.notify('unroot', freed)
        }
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
      const run = Math.max(0, s * p.vx)
      if (p.power) {
        b.vx = s * (19.5 + run * 0.34)
        b.vy = 5.4
      } else if (p.lob) {
        b.vx = s * (LOB + run * 0.2)
        b.vy = Math.sqrt(2 * 22 * Math.max(0.6, BAR - b.y))
      } else {
        b.vx = s * (DRIVE + (p === a ? 0.8 : skill * 2 - this.soft * 2.6) + run * 0.34)
        // Down from a volley, or a little skip off the turf that settles into a roll.
        b.vy = dy > 0.9 ? -3 : 1.2
      }
      b.hot = p.power ? 0.68 : 0
      b.owner = p.s
      p.energy = p.power ? 0 : Math.min(CHARGE, p.energy + 1)
      p.kick = 0.06
      this.strike(p, p.power ? 'power' : 'kick')
      return
    }
    for (const p of this.players) {
      // Just after a touch the ball can't snag on the body it is leaving, but one fired straight back still hits.
      if (p.hit && b.vx * p.s >= 0) continue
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
            // A power shot to the other player's head knocks them dizzy.
            if (b.hot && b.owner !== p.s) {
              p.dizzy = DAZE
              p.kick = 0
              b.hot = 0
              this.notify('daze', p)
            }
            const push = nx * p.s > -0.24 ? p.s : -p.s,
              soft = p === c ? 1 - 0.3 * this.soft : 1
            b.vx = push * soft * clamp(Math.abs(b.vx) + 2.2 + Math.abs(p.vx) * 0.48, 4, 14.8)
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
  // Standing still in your own box starts a countdown; when it runs out, roots hold you in place.
  // Returns true when both players are rooted, which ends the match as a draw.
  camp(p, move, dt) {
    if (p.rooted || p.dizzy) return false
    if (-p.s * p.x <= BOX) {
      p.idle = 0
      if (p.warn) {
        p.warn = 0
        this.notify('safe', p)
      }
      return false
    }
    if (!p.warn) {
      p.idle = move || Math.abs(p.vx) > 0.6 ? 0 : p.idle + dt
      if (p.idle >= IDLE) {
        p.idle = 0
        p.warn = WARN
        this.notify('warn', p)
      }
      return false
    }
    const before = Math.ceil(p.warn)
    p.warn = Math.max(0, p.warn - dt)
    if (p.warn && Math.ceil(p.warn) < before) this.notify('tick', p)
    if (p.warn || p.y > 0) return false
    p.rooted = true
    p.vx = 0
    this.notify('root', p)
    if (!this.players.every((q) => q.rooted)) return false
    this.phase = 'over'
    this.notify('end', null)
    return true
  }
  // How much gentler than its level this rival is, if at all.
  get soft() {
    return Math.max(0, EASE[this.level] ?? 0)
  }
  strike(p, type) {
    p.hit = 0.115
    p.flash = 0.17
    this.ball.spin = -this.ball.vx * 1.55
    this.notify(type, p)
  }
}
