// Short synthesized stadium cues. Audio starts with a user gesture.
let ctx, master
export const sound = {
  muted: false,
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
    if (event === 'head' || event === 'bump') tone(288, 76, 0.175, 0.45, 'triangle')
    if (event === 'kick' || event === 'power') {
      tone(240, 34, 0.23, 0.7)
      tone(335, 65, 0.16, 0.24, 'triangle')
    }
    if (event === 'power') tone(90, 1150, 0.46, 0.23, 'sawtooth')
    if (event === 'jump') tone(167, 522, 0.19, 0.11)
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
