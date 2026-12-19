import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GOAL, BAR, levels } from './match.js'

const { sin, cos, PI } = Math
const v = (...a) => new T.Vector3(...a)
const TAU = PI * 2
let seed = 9
function random() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const pick = (list) => list[Math.floor(random() * list.length)]
export function paint(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'), w, h)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
function sky(stage) {
  const [, , , top, bottom] = levels[stage]
  return paint(2048, 1200, (c, w, h) => {
    const grad = c.createLinearGradient(0, 0, 0, 610)
    grad.addColorStop(0, top)
    grad.addColorStop(
      0.6,
      ['#6ad9ff', '#ffc992', '#a5dbff', '#ea739e', '#abcff5', '#ffc0c4', '#ed635e', '#5144bd'][stage],
    )
    grad.addColorStop(1, bottom)
    c.fillStyle = grad
    c.fillRect(0, 0, w, h)
    function ellipse(x, y, rx, ry, col) {
      c.fillStyle = col
      c.beginPath()
      c.ellipse(x, y, rx, ry, 0, 0, TAU)
      c.fill()
    }
    const x = 1335,
      y = 265
    const glow = c.createRadialGradient(x, y, 10, x, y, 300)
    glow.addColorStop(0, '#ffffef')
    glow.addColorStop(0.27, '#ffffbf99')
    glow.addColorStop(1, '#ffe98600')
    ellipse(x, y, 300, 300, glow)
    ellipse(x, y, 55, 55, '#fffde9')
    if (stage === 7 || stage === 3)
      for (let i = 0; i < 200; i++) ellipse(random() * w, random() * 560, 1.6, 1.6, '#ffffffaa')
    c.globalAlpha = [3, 6, 7].includes(stage) ? 0.25 : 0.9
    for (const [x, y, s] of [
      [53, 331, 1.23],
      [309, 357, 0.65],
      [764, 391, 0.43],
      [1170, 424, 0.34],
      [1665, 309, 1.02],
      [1930, 340, 1.1],
      [558, 204, 0.45],
      [1492, 193, 0.28],
      [962, 471, 0.48],
      [361, 453, 0.54],
    ]) {
      c.save()
      c.translate(x, y)
      c.scale(s, s)
      const g = c.createLinearGradient(0, -122, 0, 12)
      g.addColorStop(0, '#fffef6')
      g.addColorStop(0.61, '#fffdf2')
      g.addColorStop(1, '#f2faffb0')
      for (let k = 0; k < 9; k++) {
        let r = (95 - 17 * Math.abs(k - 4)) * (0.58 + random() * 0.52)
        ellipse((k - 4) * 42, -r * 0.56, 1.3 * r, r * 0.74, g)
      }
      ellipse(20, -3, 282, 13, g)
      ellipse(-166, 21, 81, 4, g)
      ellipse(184, 35, 44, 4, g)
      c.restore()
    }
    c.globalAlpha = 0.62
    c.strokeStyle = '#175278'
    for (let [x, y, k] of [
      [784, 293, 1],
      [837, 269, 0.66],
      [878, 306, 0.54],
      [1560, 393, 0.54],
      [1510, 406, 0.4],
    ]) {
      c.lineWidth = 4 * k
      c.beginPath()
      c.moveTo(x - 19 * k, y - 7 * k)
      c.quadraticCurveTo(x - 6 * k, y - 6 * k, x, y + 3 * k)
      c.quadraticCurveTo(x + 5 * k, y - 10 * k, x + 17 * k, y - 12 * k)
      c.stroke()
    }
  })
}
function surface(stage) {
  const col = levels[stage][5]
  return paint(2048, 1536, (c, w, h) => {
    c.fillStyle = col
    c.fillRect(0, 0, w, h)
    const g = c.createLinearGradient(0, 0, 0, h)
    for (const [a, b] of [
      [0, '#fff1af99'],
      [0.26, '#ffedc82a'],
      [0.58, '#9a380014'],
      [0.82, '#6e250059'],
      [1, '#491a0077'],
    ])
      g.addColorStop(a, b)
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    if ([2, 5, 7].includes(stage)) {
      c.fillStyle = '#103e4521'
      for (let i = 0; i < 12; i++) c.fillRect(186 * i, 0, 93, h)
    }
    for (let i = 0; i < 3200; i++) {
      c.globalAlpha = Math.min(1, Math.max(0, (2550 - i) / 300))
      c.fillStyle = pick(['#fffee822', '#6b24100a', '#6630150d', '#fff5e30d'])
      c.beginPath()
      c.ellipse(random() * w, random() * h, random() * 66, random() * 16, random() * 0.35, 0, TAU)
      c.fill()
    }
    c.globalAlpha = 1
    for (let i = 0; i < 62000; i++) {
      c.fillStyle = pick(['#fffde655', '#79270b1b', '#6324001a'])
      c.fillRect(random() * w, random() * h * 0.91, random() * 3 + 1, random() * 3)
    }
    const shade = c.createLinearGradient(0, h * 0.79, 0, h)
    shade.addColorStop(0, '#50203900')
    shade.addColorStop(1, '#502039d9')
    c.fillStyle = shade
    c.fillRect(0, 0, w, h)
    c.translate(1024, 448)
    c.scale(w / 24, h / 24)
    c.strokeStyle = stage === 4 ? '#397ccb' : '#fffdf0ec'
    c.fillStyle = '#fffdf5'
    c.lineWidth = 0.113
    c.strokeRect(-GOAL, -4.26, GOAL * 2, 8.52)
    c.beginPath()
    c.moveTo(0, -4.26)
    c.lineTo(0, 4.26)
    c.stroke()
    for (const r of [2.09, 0.145]) {
      c.beginPath()
      c.arc(0, 0, r, 0, TAU)
      if (r < 1) c.fill()
      else c.stroke()
    }
    for (const s of [-1, 1]) {
      c.save()
      c.scale(s, 1)
      c.strokeRect(GOAL - 2.17, -2.31, 2.17, 4.62)
      c.beginPath()
      c.arc(GOAL - 2.17, 0, 1.13, PI * 0.5, PI * 1.5)
      c.stroke()
      c.restore()
    }
  })
}
export function buildWorld(scene, stage) {
  seed = 9 + stage * 48
  const root = new T.Group()
  scene.add(root)
  scene.background = sky(stage)
  scene.fog = new T.Fog(
    ['#b5eefc', '#ffcb99', '#caeffe', '#e39cbe', '#e4edff', '#ffd0d1', '#f69d86', '#7365bc'][stage],
    34,
    62,
  )
  const batch = []
  function add(geo, color, pos, scale, rot) {
    const m = new T.Matrix4().compose(pos, rot || new T.Quaternion(), scale || v(1, 1, 1))
    const g = geo.index ? geo.toNonIndexed() : geo
    g.deleteAttribute('uv')
    g.applyMatrix4(m)
    const n = g.attributes.position.count,
      colors = new Float32Array(n * 3),
      c = new T.Color(color)
    for (let i = 0; i < n; i++) c.toArray(colors, 3 * i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    batch.push(g)
  }
  function box(x, y, z, w, h, d, c, angle = 0) {
    add(
      new T.BoxGeometry(w, h, d),
      c,
      v(x, y, z),
      null,
      new T.Quaternion().setFromAxisAngle(v(0, 0, 1), angle),
    )
  }
  function rock(x, y, z, w, h, d, c, detail = 0) {
    add(
      new T.DodecahedronGeometry(1, detail),
      c,
      v(x, y, z),
      v(w, h, d),
      new T.Quaternion().setFromAxisAngle(v(0, 1, 0), random() * TAU),
    )
  }
  function rod(a, b, r, c, r2 = r, n = 8) {
    const d = b.clone().sub(a)
    add(
      new T.CylinderGeometry(r2, r, d.length(), n),
      c,
      a.clone().lerp(b, 0.5),
      null,
      new T.Quaternion().setFromUnitVectors(v(0, 1, 0), d.normalize()),
    )
  }
  function tri(a, b, d, c) {
    const g = new T.BufferGeometry().setFromPoints([a, b, d])
    g.computeVertexNormals()
    add(g, c, v(0, 0, 0))
  }
  function plane(y, z, w, h, map) {
    const geometry = new T.PlaneGeometry(w, h, 1, 24)
    if (y === 0) {
      const positions = geometry.attributes.position
      for (let i = 0; i < positions.count; i++) {
        const py = positions.getY(i)
        if (py < -10) positions.setY(i, -10 + (py + 10) * 70)
      }
    }
    const obj = new T.Mesh(geometry, new T.MeshBasicMaterial({ map, fog: false }))
    obj.rotation.x = -PI / 2
    obj.position.set(0, y, z)
    root.add(obj)
  }
  plane(0, 5, 24, 24, surface(stage))
  const ocean = paint(1536, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h)
    const palette = [
      ['#287dd0', '#12c7df', '#63f4e5', '#e8ffe5'],
      ['#429da5', '#41c3bb', '#72d4b2', '#d9f5ba'],
      ['#308694', '#46b389', '#7ab43c', '#a2d94a'],
      ['#322775', '#6248a2', '#b358a0', '#fc927e'],
      ['#528bd8', '#729ee7', '#cbe6ff', '#ffffff'],
      ['#7fbd58', '#78aa52', '#90c35a', '#bddf7a'],
      ['#753c70', '#a6475d', '#ed6939', '#ffca79'],
      ['#382257', '#421663', '#56449c', '#ab6bb4'],
    ][stage]
    ;[0, 0.5, 0.88, 1].forEach((s, i) => g.addColorStop(s, palette[i]))
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    for (let j = 0; j < 980; j++) {
      c.fillStyle = pick(
        stage ? ['#faffff41', '#0095c019', '#f7fcff30'] : ['#faffffab', '#0095c035', '#f7fcff70'],
      )
      c.fillRect(random() * w, random() * h, 5 + random() * 52, 1 + random() * 4)
    }
  })
  plane(-0.09, -11.72, 26, 10.3, ocean)
  const palm = (x, y, z, h, lean = 1) => {
    const point = (t) => v(x + lean * (t * t * 0.7 + t * 0.3), y + h * t, z)
    for (let k = 0; k < 13; k++) {
      const r = h * (0.039 - 0.00133 * k)
      rod(point(k / 13), point((k + 1) / 13), r, pick(['#b5652e', '#cd7c34', '#995024']), r * 0.84)
    }
    const o = point(1)
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4,
        dir = v(cos(a), 0, sin(a)),
        across = v(-sin(a), 0, cos(a))
      const len = h * (0.4 + random() * 0.19),
        lift = (j % 3) * 0.34 + 0.11
      const curve = (t) =>
        o
          .clone()
          .addScaledVector(dir, t * len)
          .add(v(0, len * (lift * sin(t * 2.2) - t * t * 0.59), 0))
      const color = pick(['#239543', '#43af2e', '#5dbd24', '#178840', '#8bcd21'])
      for (let k = 0; k < 10; k++) {
        const t = k / 10
        for (const s of [-1, 1]) {
          const edge = (f) =>
            curve(f + 0.065)
              .addScaledVector(across, s * len * 0.173 * sin(PI * f))
              .add(v(0, -0.072 * len * sin(PI * f), 0))
          const a = curve(t),
            b = curve(t + 0.1),
            c = edge(t),
            d = edge(t + 0.095)
          if (k % 3 === 1) c.lerp(a, 0.52)
          tri(a, b, d, color)
          tri(a, d, c, color)
        }
      }
    }
    for (let j = -1; j <= 1; j++)
      rock(o.x + j * 0.033 * h, o.y - h * 0.045, o.z + 0.1, h * 0.035, h * 0.044, h * 0.038, '#864021')
  }
  function umbrella(x, z, h, r, col) {
    rod(v(x, 0, z), v(x, h, z), 0.042, '#f5bf77')
    for (let j = 0; j < 12; j++) {
      const p = (k, f) => v(x + cos((k * PI) / 6) * r * f, h - 0.47 * f * f, z + sin((k * PI) / 6) * r * f)
      const c = j % 2 ? '#fff9dd' : col
      tri(p(j, 0), p(j, 1), p(j + 1, 1), c)
      tri(p(j, 1), p(j + 1, 1), p(j + 0.5, 1.17), c)
    }
    rock(x, h + 0.02, z, 0.07, 0.1, 0.07, '#fff8de')
  }
  function boat(x, z, s, c) {
    const pos = (a, b) => v(x + a * s, b * s, z)
    rod(pos(0, 0), pos(0, 1.82), 0.019, '#734b49')
    tri(pos(0.05, 0.36), pos(0.05, 1.83), pos(0.72, 0.36), '#fffbe7')
    tri(pos(-0.07, 0.33), pos(-0.07, 1.6), pos(-0.83, 0.33), c)
    rock(x, 0.043, z, s, 0.19 * s, 0.37 * s, '#fcfbdd')
    box(x, 0.133, z, 0.96 * s, 0.093 * s, 0.64 * s, c)
  }
  const greens = ['#29904b', '#74bf29', '#1b7849', '#a7d32b']
  function pine(x, y, z, h, snow = false) {
    rod(v(x, y, z), v(x, y + h * 0.65, z), h * 0.047, '#633934')
    for (let j = 0; j < 3; j++) {
      let p = v(x, y + h * (0.16 + 0.2 * j), z),
        q = v(x, y + h * (0.66 + 0.2 * j), z),
        r = h * (0.29 - j * 0.047)
      rod(p, q, r, '#107661', 0.01)
      if (snow) rod(p.lerp(q, 0.23), q, r * 0.83, '#eefcff', 0.01)
    }
  }
  function mountains(snow) {
    for (let k = -4; k <= 4; k++) {
      const h = 2 + random() * 3
      const p = v(3 * k, -1, -16),
        q = v(3 * k + 0.89, h, -16)
      rod(p, q, 4.2, '#608ab3', 0.1, 7)
      if (snow) rod(p.lerp(q, 0.62), q, 1.76, '#fffbef', 0.12, 7)
    }
  }
  if (stage === 0 || stage === 6) {
    for (const s of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const x = s * (4.84 + random() * 6),
          h = 0.48 + random() * 1.86
        rock(x, -0.45, -15, 2.29, h, 1.44, stage ? '#704357' : '#479dac')
        rock(x, h * 0.52, -15, 1.6, h * 0.39, 1.16, stage ? '#8f483c' : '#53b763')
      }
      palm(s * 9.44, 0, -5.6, 5.86, -s * 1.08)
      palm(s * 7.62, 0, -7.1, 4.26, -s * 1.76)
      for (let k = 0; k < 28; k++)
        rock(
          s * (5 + random() * 6),
          0.11,
          -5.97 + random(),
          0.27 + random() * 0.72,
          0.3 + random() * 0.66,
          0.65,
          pick(greens),
        )
    }
    if (!stage) {
      boat(-2.07, -13.4, 0.69, '#ff572a')
      boat(2.52, -14.7, 0.47, '#ffb623')
      umbrella(-5.66, -5.65, 2.16, 1.32, '#ff3e26')
      umbrella(5.43, -5.9, 2.18, 1.36, '#ff9721')
      umbrella(6.98, -6, 1.68, 0.96, '#15bad5')
      for (const s of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const x = s * (4.94 + k * 1.11)
          rod(v(x, 0, -4.9), v(x, 0.86, -4.9), 0.095, '#af622e')
          for (let j = 0; j < 6; j++) {
            const f = (t) => v(x + 1.11 * t * s, 0.7 - 0.2 * sin(PI * t), -4.9)
            rod(f(j / 6), f((j + 1) / 6), 0.033, '#ffdd9c')
          }
        }
      }
    } else {
      rod(v(0, -0.4, -15), v(0, 3.34, -15), 4, '#613747', 0.99)
      for (let i = -4; i <= 4; i++)
        rod(v(i * 0.22, 3.33, -13.94), v(i * 0.48, random() * 2, -12.4), 0.094, '#ff5719')
      for (let i = 0; i < 8; i++) rock(-i * 0.3, 3.65 + i * 0.46, -15, 0.51 + i * 0.11, 0.64, 0.57, '#815465')
    }
  }
  if (stage === 1) {
    for (let k = -5; k <= 5; k++) {
      const h = random() * 3 + 1.45
      for (let i = 0; i < 4; i++)
        rod(
          v(k * 2, (i * h) / 4, -14),
          v(k * 2, ((i + 1) * h) / 4, -14),
          1.74 - i * 0.23,
          ['#b95237', '#dd6434', '#c75132', '#ff9853'][i],
          1.54 - i * 0.23,
        )
    }
    for (let x of [-9, -6, -3.3, 2.9, 6.5, 8.8]) {
      const h = random() * 2.4 + 1.4
      rod(v(x, 0, -6), v(x, h, -6), 0.19, '#219963')
      for (let s of [-1, 1]) {
        rod(v(x, 0.55 * h, -6), v(x + s * 0.47, 0.55 * h, -6), 0.12, '#41af59')
        rod(v(x + s * 0.47, 0.55 * h, -6), v(x + s * 0.47, 0.8 * h, -6), 0.12, '#41af59')
      }
    }
  }
  if ([2, 4, 5].includes(stage)) {
    mountains(true)
    for (let i = 0; i < 34; i++) {
      const x = random() * 23 - 11.5,
        h = 1.3 + random() * 2.65,
        z = -7 - random() * 5
      if (Math.abs(x) < (stage === 5 ? 2.3 : 1.64)) continue
      rock(x, -0.22, z, 2.4, 0.53, 1.68, stage === 4 ? '#e6faff' : '#6ca93e')
      if (stage !== 5) pine(x, 0, z, h, stage === 4)
      else {
        rod(v(x, 0, z), v(x, h * 0.71, z), 0.099, '#663541')
        for (let j = 0; j < 5; j++)
          rock(
            x + random() - 0.5,
            h * 0.73 + random() * 0.71,
            z,
            0.86,
            0.79,
            0.84,
            pick(['#ff5992', '#ffbbcf', '#fd90b3']),
          )
      }
    }
    if (stage === 5) {
      for (const s of [-1, 1]) box(1.58 * s, 1.6, -7, 0.23, 3.3, 0.25, '#ea3619')
      for (const y of [2.56, 3.09]) box(0, y, -7, 4.77, 0.23, 0.33, '#ea3619')
      box(0, 3.25, -7, 5, 0.17, 0.36, '#231a3e')
    }
  }
  if (stage === 3 || stage === 7) {
    for (let k = -10; k <= 10; k++) {
      const h = 1.88 + random() * 4
      box(k * 1.12, h / 2, -14, 1.13, h, 1, pick(['#343776', '#2b2352', '#684785']))
      for (let j = 0.39; j < h; j += 0.37)
        for (let a of [-0.3, 0, 0.3])
          if (random() < 0.52)
            box(k * 1.12 + a, j, -13.48, 0.14, 0.17, 0.04, pick(['#ffd870', '#52e2ff', '#ff6191']))
    }
    if (stage === 3) {
      box(0, 0.54, -9.46, 24, 0.12, 0.5, '#361f47')
      for (let x = -9; x < 11; x += 6) {
        box(x, 1.2, -9.5, 0.22, 2.46, 0.44, '#69356a')
        for (let k = 0; k < 12; k++) {
          const cable = (t) => v(x + 6 * t, 2.43 - 1.59 * sin(t * PI), -9.45)
          rod(cable(k / 12), cable((k + 1) / 12), 0.036, '#e4646f')
          let p = cable(k / 12)
          rod(p, v(p.x, 0.54, p.z), 0.018, '#fc9859')
        }
      }
    }
    if (stage === 7) {
      for (let j = 0; j < 5; j++) {
        box(0, j * 0.44, -6 - j, 23, 0.52, 1, '#382460')
        for (let i = -35; i <= 35; i++)
          rock(
            i * 0.32,
            j * 0.44 + 0.36,
            -6 - j,
            0.15,
            0.24,
            0.15,
            pick(['#ffce3e', '#cc61fa', '#ffffff', '#ff5533', '#20ceff']),
          )
      }
      for (const x of [-7, -3, 3, 7]) {
        box(x, 2.4, -10, 0.14, 4.8, 0.2, '#2e2464')
        for (let j = 0; j < 3; j++)
          for (let i = -2; i <= 2; i++) rock(x + i * 0.29, 4.56 + j * 0.3, -10, 0.16, 0.16, 0.15, '#fffef1')
      }
    }
  }
  // Festival pennants
  for (const s of [-1, 1]) {
    const f = (t) => v(s * (10.7 - 7.54 * t), 5.1 - 1.93 * t - 0.73 * sin(PI * t), -7.25)
    const end = f(1)
    rod(v(end.x, 0, end.z), end, 0.039, '#99582e')
    rock(end.x, end.y, end.z, 0.078, 0.076, 0.078, '#ffed86')
    for (let j = 0; j < 16; j++) {
      let a = f(j / 16),
        b = f((j + 1) / 16)
      rod(a, b, 0.016, '#5e4340')
      const tip = a.clone().lerp(b, 0.55)
      tip.y -= 0.42
      tip.x += 0.11
      tri(a, b.clone().lerp(a, 0.18), tip, ['#ff4332', '#ffbf12', '#18bdea', '#fffeec', '#ff7a1d'][j % 5])
    }
  }
  for (const s of [-1, 1]) {
    const pos = (x, y, z) => v(s * (GOAL + x + 0.125 * z), y, z)
    const net = '#fffbf2',
      metal = '#ffffff',
      team = s === 1 ? '#ff4221' : '#0983f4'
    for (let j = 0; j <= 12; j++) {
      const z = -1.97 + (j * 3.94) / 12
      rod(pos(1.56, 0, z), pos(1.12, BAR, z), 0.014, net)
      rod(pos(0, BAR, z), pos(1.12, BAR, z), 0.014, net)
    }
    for (let j = 0; j <= 11; j++) {
      let y = (j * BAR) / 11,
        x = 1.56 - (0.44 * j) / 11
      rod(pos(x, y, -1.97), pos(x, y, 1.97), 0.014, net)
      for (let z of [-1.97, 1.97]) rod(pos(0, y, z), pos(x, y, z), 0.015, net)
    }
    for (const z of [-1.97, 1.97]) {
      for (let j = 0; j < 5; j++) rod(pos(j * 0.312, 0, z), pos(j * 0.224, BAR, z), 0.014, net)
      rod(pos(0, 0, z), pos(1.56, 0, z), 0.071, metal)
      rod(pos(1.56, 0, z), pos(1.12, BAR, z), 0.053, metal)
      rod(pos(0, BAR, z), pos(1.12, BAR, z), 0.06, metal)
      rod(pos(0, 0, z), pos(0, BAR, z), 0.092, metal)
      for (let y of [0.14, 0.41, BAR - 0.26, BAR - 0.53]) rod(pos(0, y, z), pos(0, y + 0.144, z), 0.094, team)
      rock(...pos(0, BAR, z), 0.1, 0.103, 0.1, team, 1)
    }
    rod(pos(0, BAR, -1.97), pos(0, BAR, 1.97), 0.094, metal)
    rod(pos(1.12, BAR, -1.97), pos(1.12, BAR, 1.97), 0.059, metal)
    for (let j = 0; j < 78; j++) {
      const x = s * (1 + random() * 9),
        z = 4.73 + random() * 4.5,
        r = 0.021 + random() * 0.094
      rock(x, 0.006, z, r, r * 0.51, r * 0.69, pick(['#f3bf7c', '#ab6443', '#ffe7b1']))
    }
  }
  // Small foreground mounds frame the touch controls in portrait mode.
  for (const s of [-1, 1]) {
    for (let k = 0; k < 22; k++) {
      const x = s * (8.25 + random() * 2.3),
        z = 18.6 + random() * 14
      rock(x, 0, z, random() + 0.48, 0.34 + random() * 0.73, 1.48, stage === 4 ? '#effaff' : pick(greens))
    }
  }
  const scenery = new T.Mesh(
    mergeGeometries(batch),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide }),
  )
  scenery.receiveShadow = true
  scenery.castShadow = true
  root.add(scenery)
  root.children[0].material = new T.MeshLambertMaterial({
    map: root.children[0].material.map,
    color: '#f2e3d5',
  })
  root.children[0].receiveShadow = true
  return () => {
    scene.background.dispose()
    scene.remove(root)
    root.traverse((o) => {
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
    })
  }
}
