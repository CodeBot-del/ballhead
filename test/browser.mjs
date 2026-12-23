// Run against the Vite dev server. Chromium uses an isolated, ephemeral profile.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  // Access the active match only in this test tab. Start each scenario at match point.
  await page.route('**/src/main.js*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()) + '\nwindow.testMatch=()=>game;' })
  })
  await page.goto('http://127.0.0.1:5173/')
  const by = (s) => page.locator(s)
  const text = (s) => page.getByText(s, { exact: true })
  const finish = async (win) => {
    await page.evaluate((w) => {
      const game = window.testMatch()
      game.phase = 'live'
      game.score[w ? 0 : 1] = 6
      Object.assign(game.ball, { x: w ? 8.06 : -8.06, y: 1, vx: w ? 14 : -14, vy: 0 })
    }, win)
    await by('#heading').waitFor()
  }
  await by('#help').tap()
  await text('Got it').tap()
  await by('#tour').tap()
  assert.equal(await by('#stages button:disabled').count(), 7)
  await by('#panel .square').tap()
  await by('#start').tap()
  await page.waitForFunction(() => window.testMatch().phase === 'live')
  await by('[data-key="jump"]').tap()
  await page.waitForFunction(() => window.testMatch().players[0].y > 0.2)
  await by('[data-key="kick"]').tap()
  await page.waitForFunction(() => window.testMatch().players[0].kick > 0 && !window.testMatch().players[0].lob)
  await page.waitForFunction(() => window.testMatch().players[0].cool === 0)
  await by('[data-key="lob"]').tap()
  await page.waitForFunction(() => window.testMatch().players[0].kick > 0 && window.testMatch().players[0].lob)
  // Turning a phone upright pauses the match behind the rotate screen.
  await page.setViewportSize({ width: 540, height: 960 })
  await by('#rotate').waitFor()
  await text('Paused').waitFor()
  await page.setViewportSize({ width: 960, height: 540 })
  await by('#rotate').waitFor({ state: 'hidden' })
  await text('Resume').tap()
  await by('#pause').tap()
  await text('Resume').tap()
  await finish(false)
  await text('Rematch').tap()
  await finish(true)
  await text('Next court').tap()
  await text('Canyon Creek').waitFor()
  await page.reload()
  await text('Canyon Creek').waitFor()
  console.log('Touch controls, loss, rematch, unlock and reload passed')
  for (let i = 1; i < 8; i++) {
    await by('#start').tap()
    await finish(true)
    if (i < 7) await text('Next court').tap()
  }
  assert.equal(await by('#heading').innerText(), 'CHAMPION!')
  await text('World Tour').tap()
  await by('#stages').waitFor()
  assert.equal(await by('#stages button:disabled').count(), 0)
  assert.deepEqual(errors, [])
  console.log('All eight courts and the final trophy screen passed')
} finally {
  await browser.close()
}
