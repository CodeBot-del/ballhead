// Short synthesized stadium cues. Audio starts with a user gesture.
let ctx, master
// Seconds between ball hits on players below which they count as one rattle (see play).
const RATTLE = 0.28
export const sound = {
  muted: false,
  lastHit: -1,
  enable() {
    if (!window.AudioContext) return
    if (!ctx) {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.connect(ctx.destination)
    }
    master.gain.value = this.muted ? 0 : 0.45
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  },
  play(event) {
    if (!ctx || this.muted) return
    const tone = (from, to, duration, volume = 0.2, type = 'sine', delay = 0) => {
      const oscillator = ctx.createOscillator(),
        gain = ctx.createGain(),
        t = ctx.currentTime + delay
      oscillator.type = type
      oscillator.frequency.setValueAtTime(from, t)
      oscillator.frequency.exponentialRampToValueAtTime(to, t + duration)
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.007)
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
      oscillator.connect(gain)
      gain.connect(master)
      oscillator.start(t)
      oscillator.stop(t + duration + 0.01)
    }
    if (event === 'click') tone(520, 780, 0.11)
    if (event === 'bounce') tone(155, 45, 0.16, 0.35)
    if (event === 'head' || event === 'bump') {
      // A ball rattling between two players pressed together would thud many times a second: a hit that
      // follows another within RATTLE stays silent, and every hit restarts the wait, so only the first of
      // a flurry sounds.
      const now = ctx.currentTime,
        rattle = now - this.lastHit < RATTLE
      this.lastHit = now
      if (!rattle) tone(288, 76, 0.175, 0.45, 'triangle')
    }
    if (event === 'kick' || event === 'power') {
      tone(240, 34, 0.23, 0.7)
      tone(335, 65, 0.16, 0.24, 'triangle')
    }
    if (event === 'power') tone(90, 1150, 0.46, 0.23, 'sawtooth')
    if (event === 'jump') tone(167, 522, 0.19, 0.11)
    // Root countdown: a rising alarm, ticks that climb in pitch, a creaking growl, and a woody crack on release.
    if (event === 'warn') {
      tone(660, 990, 0.14, 0.16, 'square')
      tone(660, 990, 0.14, 0.16, 'square', 0.17)
    }
    if (event === 'tick') tone(990, 1000, 0.12, 0.2, 'square')
    // Dazed: a hollow bonk, then a little circle of twittering chirps.
    if (event === 'daze') {
      tone(420, 70, 0.3, 0.6, 'triangle')
      tone(880, 300, 0.22, 0.18, 'square')
      for (let k = 0; k < 6; k++) tone(1900 + (k % 2) * 500, 2600 + (k % 2) * 400, 0.07, 0.07, 'sine', 0.22 + k * 0.11)
    }
    if (event === 'wake') tone(300, 720, 0.18, 0.14, 'triangle')
    if (event === 'safe') tone(520, 880, 0.16, 0.12, 'triangle')
    if (event === 'root' || event === 'unroot') {
      const long = event === 'root'
      const buffer = ctx.createBuffer(1, ctx.sampleRate * (long ? 0.9 : 0.45), ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let j = 0; j < data.length; j++) {
        const k = j / data.length
        data[j] = (Math.random() - 0.5) * (long ? Math.sin(k * Math.PI) * (0.6 + 0.4 * Math.sin(j * 0.004)) : (1 - k) ** 3)
      }
      const noise = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter()
      noise.buffer = buffer
      filter.type = long ? 'lowpass' : 'bandpass'
      filter.frequency.value = long ? 520 : 1600
      noise.connect(filter)
      filter.connect(master)
      noise.start()
      if (long) tone(140, 52, 0.85, 0.32, 'sawtooth')
      else {
        tone(320, 60, 0.3, 0.5, 'triangle')
        tone(1400, 300, 0.12, 0.18, 'square')
      }
    }
    if (event === 'post') {
      tone(656, 632, 0.25)
      tone(900, 860, 0.18)
    }
    if (event === 'whistle') {
      tone(1240, 1640, 0.18, 0.12)
      tone(1630, 1580, 0.26, 0.13, 'sine', 0.105)
    }
    if (event === 'goal' || event === 'loss' || event === 'win') {
      const melody =
        event === 'win'
          ? [392, 494, 587, 784, 988, 1175, 1568]
          : event === 'loss'
            ? [440, 392, 330, 220]
            : [392, 523, 659, 784]
      melody.forEach((f, i) => tone(f, f * 1.01, 0.5, 0.34, 'triangle', i * 0.1))
      if (event === 'goal') {
        const buffer = ctx.createBuffer(1, ctx.sampleRate * 1.3, ctx.sampleRate)
        const data = buffer.getChannelData(0)
        for (let j = 0; j < data.length; j++)
          data[j] = (Math.random() - 0.5) * Math.sin((j / data.length) * Math.PI) ** 2 * 0.35
        const noise = ctx.createBufferSource(),
          filter = ctx.createBiquadFilter()
        noise.buffer = buffer
        filter.frequency.value = 1230
        noise.connect(filter)
        filter.connect(master)
        noise.start()
      }
    }
  },
}
