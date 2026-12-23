import { Match, STEP, GOAL } from '../src/match.js'
for (let i = 0; i < 8; i++) {
  let scores = [0, 0],
    times = 0,
    max = 0,
    wins = 0,
    stuck = 0
  for (let j = 0; j < 60; j++) {
    const game = new Match(i)
    game.reset()
    let t = 0
    for (; t < 120 * 260 && game.phase !== 'over'; t++) {
      let b = game.ball,
        p = game.players[0],
        rival = game.players[1],
        dx = b.x - p.x,
        aim = Math.min(4, b.x + b.vx * 0.13 - 1.32),
        strike = dx < 2.3 && dx > 0 && b.y < 1.5,
        // Lob over a rival planted close in front, or into the goal from nine to twelve metres; drive otherwise.
        lob = (rival.x - p.x < 3.2 && rival.y < 0.4) || (GOAL - p.x > 9 && GOAL - p.x < 12)
      game.step(STEP, {
        move: Math.abs(aim - p.x) > 0.32 ? Math.sign(aim - p.x) : 0,
        kick: strike && !lob,
        lob: strike && lob,
        jump: b.y > 2.8 && Math.abs(dx + 0.2 * b.vx) < 1.7 && b.vy < 3,
      })
    }
    times += t / 120
    max = Math.max(max, t / 120)
    scores[0] += game.score[0]
    scores[1] += game.score[1]
    if (game.score[0] === 7) wins++
    if (game.phase !== 'over') stuck++
  }
  console.log({
    level: i + 1,
    scores,
    wins,
    meanSeconds: Math.round(times / 60),
    maxSeconds: max,
    timeouts: stuck,
  })
}
