import { T } from '../../state/i18n';
import type { AsciiOptions } from '../../state/media';

// Decode SVG in image mode only. Never insert user markup into the studio or exported HTML.
export async function outlineImage(svg: string) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error(T('SVG를 읽을 수 없습니다'));
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const k = 512 / Math.max(img.naturalWidth, img.naturalHeight, 1);
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A self-contained renderer so an exported HTML file can replay the same geometry offline.
// Project surfaces into a character-cell z-buffer. Both text and pixels read that buffer.
export function createAscii(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const glyphs = document.createElement('canvas');
  const g = glyphs.getContext('2d')!;
  const bloom = document.createElement('canvas');
  const b = bloom.getContext('2d')!;
  const blurred = document.createElement('canvas');
  const blur = blurred.getContext('2d')!;
  const { sin, cos, PI, floor, min, max, abs, pow, hypot } = Math;
  const tau = PI * 2;
  const clamp = (n: number) => max(0, min(1, n));
  const hash = (i: number) => {
    let n = Math.imul(i + 173, 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const ramps: Record<AsciiOptions['charset'], string> = {
    'Classic ASCII': '.,:;i+*xX#%@',
    Numeric: '11732459680',
    Hacker: '._/!1<>=$0#',
    Signal: '·:┄┆╱╲┼╫╋█',
    Symbols: '·°+×○◇∆●◆★',
    Alpha: 'iltrnuvXZQMW',
    Blocky: '░░▒▒▓▓██',
    Thin: '.·:;!|/t+lI',
    Japanese: '。ノシヤトネキホ夢蝶龍',
    Brutal: '.:!||+XX##@@',
    Retro: '∙○◌◈♢♥♣♠▣',
    Pixel: '·▫▪▖▞▚▩▉█',
    'Tech Mono': ':|1/[=]A8#0',
    Flora: '·°⁕✧✿❀❁✽✹',
  };
  const colors: Partial<Record<AsciiOptions['palette'] | AsciiOptions['scene'], string[]>> = {
    Octopus: ['644bc7', 'bc63fc', 'ff87c3', 'ffdcc5'],
    Planet: ['7750ed', 'f0767e', 'ffa957', 'fff3ca'],
    Tree: ['167477', '27cc99', 'b4fcad', 'fff697'],
    Donut: ['ec517d', 'f994c7', 'ffcb9e', 'fff5ce'],
    DNA: ['486bff', '34d5ef', 'e365e7', 'ffbfd4'],
    'Black Hole': ['7631df', 'ff7234', 'ffc463', 'fffadb'],
    Crystal: ['3950de', '23bfef', '7cffde', 'fffbee'],
    Knot: ['7837fb', 'fb65bb', 'ff9377', 'ffe6bb'],
    Galaxy: ['3568df', '966dff', 'ff8dab', 'fff4d7'],
    Text: ['475cdc', '41e2ff', '96fff1', 'ecffff'],
    Green: ['22fc87'],
    Amber: ['ffad33'],
    Cyan: ['38f0ff'],
    Pink: ['ff69b4'],
    Violet: ['b889ff'],
    Red: ['ff403c'],
    Matrix: ['087640', '21ed69', 'beffce'],
    Sunset: ['7432cc', 'ff5184', 'ffc456'],
    Molten: ['cb261b', 'ff741c', 'ffeb70'],
    Aurora: ['5957f5', '0df3bf', 'b8ff76'],
    Acid: ['49d959', 'ceff18', 'fcffb7'],
    Synthwave: ['6341ff', 'f434e3', '55ffff'],
    Ocean: ['145ce3', '25bdff', '71ffe2'],
    Prism: ['ff6173', 'ffb93b', 'b2f83d', '2ce9ea', 'a38aff', 'ff77db'],
  };
  const parse = (hex: string) => parseInt(hex.replace('#', ''), 16);
  const channel = (rgb: number, shift: number) => (rgb >> shift) & 255;

  // Text, photo and outline inputs are sampled once per shape change.
  let cachedKey = '',
    cachedImage: CanvasImageSource | null = null;
  const relief: number[] = [];
  function extrude(p: AsciiOptions, input: HTMLCanvasElement | null) {
    const key = [p.scene, p.detail, p.depth, p.cutOut, p.text].join('/');
    if (key === cachedKey && input === cachedImage) return;
    cachedKey = key;
    cachedImage = input;
    relief.length = 0;
    const raster = document.createElement('canvas');
    const r = raster.getContext('2d', { willReadFrequently: true })!;
    const size = p.detail * 2;
    const text = p.scene === 'Text';
    if (!text && !input) return;
    r.font = '900 100px sans-serif';
    const aspect = text ? max(0.65, r.measureText(p.text).width / 92) : input!.width / input!.height;
    const w = (raster.width = max(1, Math.round(size * min(1, aspect))));
    const h = (raster.height = max(1, Math.round(size / max(1, aspect))));
    if (text) {
      r.font = '900 ' + h + 'px sans-serif';
      r.fillStyle = '#fff';
      r.textAlign = 'center';
      r.textBaseline = 'middle';
      r.fillText(p.text, w / 2, h * 0.53, w * 0.97);
    } else r.drawImage(input!, 0, 0, w, h);
    const d = r.getImageData(0, 0, w, h).data;
    const photo = p.scene === 'Image';
    const light = (i: number) => (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    const solid = (i: number) => d[i + 3] > 96 && (!photo || light(i) >= p.cutOut);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4;
        if (!solid(o)) continue;
        const edge =
          !i ||
          !j ||
          i === w - 1 ||
          j === h - 1 ||
          !solid(o - 4) ||
          !solid(o + 4) ||
          !solid(o - w * 4) ||
          !solid(o + w * 4);
        if (p.scene === 'SVG' && !edge) continue;
        const x = ((i - w / 2) * 2) / size,
          y = ((h / 2 - j) * 2) / size;
        const l = photo ? light(o) : 0.75 + 0.18 * y - 0.1 * x;
        const z = p.depth * (photo ? (l - 0.35) * 0.95 : 0.24);
        const rgb = photo ? d[o] * 65536 + d[o + 1] * 256 + d[o + 2] : -1;
        relief.push(x, y, z, l, rgb);
        if (p.depth > 0) {
          const back = -0.24 * p.depth;
          if (!photo) relief.push(x, y, back, l * 0.7, rgb);
          if (edge) for (let v = back; v < z; v += 2 / size) relief.push(x, y, v, l * 0.5, rgb);
        }
      }
  }

  let depth = new Float32Array(),
    ink = new Int32Array(),
    value = new Float32Array();
  let grid: string[] = [],
    cols = 0,
    rows = 0;
  function draw(p: AsciiOptions, phase: number, input: HTMLCanvasElement | null) {
    const W = canvas.width,
      H = canvas.height;
    const cell = max(min(W, H * 1.6), max(W, H) / 3) / p.detail;
    cols = Math.ceil(W / cell);
    rows = Math.ceil(H / (cell * 1.38));
    const n = cols * rows;
    if (depth.length !== n) {
      depth = new Float32Array(n);
      value = new Float32Array(n);
      ink = new Int32Array(n);
      grid = new Array(n);
    }
    depth.fill(-Infinity);
    grid.fill(' ');
    const angle = tau * phase;
    // Integral windings + periodic residual keep fractional tempo / spin continuous at the seam.
    const beats = Math.round(p.tempo);
    const t = angle * beats + (p.tempo - beats) * sin(angle) * 1.8;
    const spin = (p.spin * p.tempo) / 100;
    const turns = Math.round(spin);
    const turn = (p.turn * PI) / 180 + tau * turns * phase + (spin - turns) * 2.2 * sin(angle);
    const tilt = (p.tilt * PI) / 180;
    const ct = cos(turn),
      st = sin(turn),
      ca = cos(tilt),
      sa = sin(tilt);
    const m = p.motion,
      seed = p.variation * 13219;
    const scale = min(W, H) * 0.436 * p.zoom;
    const f = (1 - cos(t)) * 0.5 * m;
    const scene = p.scene;
    let id = seed;
    function point(x: number, y: number, z: number, l: number, rgb = -1) {
      const i = ++id;
      const rnd = hash(i);
      let a = 0;
      switch (p.animation) {
        case 'Scatter':
          x += (rnd - 0.5) * f;
          y += (hash(-i) - 0.5) * f;
          z += (hash(i * 7) - 0.5) * f;
          break;
        case 'Vortex':
          a = hypot(x, z) * f * 5;
          y += sin(6 * x + t) * f * 0.3;
          break;
        case 'Swarm':
          x += sin(rnd * 37 + t) * m * 0.14;
          y += cos(rnd * 19 - t) * m * 0.18;
          break;
        case 'Melt':
          y -= f * pow(0.5 + 0.5 * sin(x * 17 + z * 4), 3) * (1 - y) * 0.58;
          break;
        case 'Pixelate': {
          const k = 1 / (0.001 + f * 0.115);
          x = Math.round(x * k) / k;
          y = Math.round(y * k) / k;
          break;
        }
        case 'Build':
          if (y > 1.1 - f * 1.52 + rnd * 0.08) return;
          break;
        case 'Slices':
          x += sin(floor(y * 9) * 1.73 + t) * f * 0.32;
          break;
        case 'Globe': {
          const k = 1 + f * (0.88 / max(0.08, hypot(x, y, z)) - 1);
          x *= k;
          y *= k;
          z *= k;
          break;
        }
        case 'Twist':
          a = y * m * sin(t) * 2;
          break;
        case 'Wave':
          y += 0.16 * m * sin(t + x * 6 + z * 2);
          break;
        case 'Glitch': {
          const jitter = hash(floor(y * 26) + floor(sin(t) * 8));
          if (jitter > 0.79) x += (jitter - 0.9) * 3 * m;
          break;
        }
      }
      const c = a ? cos(turn + a) : ct,
        s = a ? sin(turn + a) : st;
      const X = x * c + z * s,
        Z = z * c - x * s;
      const Y = y * ca - Z * sa,
        D = y * sa + Z * ca;
      const k = scale / max(0.4, 1 - D * 0.17);
      const u = floor(cols * (0.5 + (X * k) / W)),
        v = floor(rows * (0.5 - (Y * k) / H));
      const o = u + v * cols;
      if (u < 0 || v < 0 || u >= cols || v >= rows || depth[o] >= D) return;
      depth[o] = D;
      value[o] = clamp(l * (0.95 + D * 0.2) + (rnd - 0.5) * 0.13);
      ink[o] = rgb;
    }
    const res = p.detail;
    function sphere(x: number, y: number, z: number, radius: number, height = radius, tint = -1) {
      const count = Math.ceil(res * res * radius * height * 3);
      for (let i = 0; i < count; i++) {
        const v = (2 * i) / count - 1,
          r = Math.sqrt(1 - v * v);
        const u = i * 2.399963,
          dx = cos(u) * r,
          dz = sin(u) * r;
        let l = 0.56 + 0.27 * v - 0.16 * dx + 0.13 * dz;
        if (scene === 'Planet') l += 0.12 * sin(23 * v + sin(u * 4 + t) * m * 0.4);
        point(x + dx * radius, y + v * height, z + dz * radius, l, tint);
      }
    }
    const bob = sin(t) * 0.06 * m;
    switch (scene) {
      case 'Octopus': {
        sphere(0, 0.43 + bob, 0, 0.418, 0.49);
        for (const sign of [-1, 1]) {
          sphere(sign * 0.183, 0.3 + bob, 0.366, 0.085, 0.1, 0xffefc8);
          sphere(sign * 0.177, 0.285 + bob, 0.429, 0.046, 0.066, 0x23163f);
          sphere(sign * 0.177 - 0.014, 0.315 + bob, 0.472, 0.017, 0.017, 0xffffff);
        }
        for (let arm = 0; arm < 8; arm++) {
          // Four pairs fan out from front to back. Bend each tapered tube
          // along its own travelling wave, then curl the tip around a spiral.
          const side = arm % 2 ? 1 : -1,
            pair = floor(arm / 2);
          const wave = t + arm * 1.82 + p.variation;
          const reach = 0.125 + pair * 0.335;
          const spread = 0.15 + 0.13 * sin(((pair + 0.5) * PI) / 4);
          let lastX = spread,
            lastY = 0.13;
          for (let j = 0; j <= res; j++) {
            const q = j / res,
              u = min(1, q / 0.68);
            const radius = 0.114 * pow(1 - q, 1.3) + 0.018;
            const curl = max(0, q - 0.68) * (16 + 2 * cos(wave) * m);
            const tip = (0.086 + pair * 0.018) * (1 - curl * 0.065);
            const x = spread + (reach - spread) * u + 0.057 * sin(wave + u * 5) * m * u + tip * (1 - cos(curl));
            const y =
              0.13 -
              (0.89 - 0.17 * pair) * u -
              0.15 * sin(PI * u) +
              0.105 * sin(wave - u * 3) * u * m -
              tip * sin(curl);
            const z = (1.5 - pair) * (0.14 + 0.24 * u) + sin(wave + q * 3) * m * u * 0.14;
            const length = hypot(y - lastY, x - lastX) || 1;
            for (let k = 0; k < 14; k++) {
              const v = (k * tau) / 14;
              const dr = (radius * cos(v)) / length;
              point(
                side * (x - dr * (y - lastY)),
                y + bob + dr * (x - lastX),
                z + radius * sin(v),
                0.49 + 0.21 * cos(v) + 0.12 * sin(q * 45),
              );
            }
            lastX = x;
            lastY = y;
          }
        }
        break;
      }
      case 'Planet':
      case 'Black Hole': {
        const planet = scene === 'Planet';
        if (planet) {
          sphere(0, 0, 0, 0.57);
          sphere(0.8 * cos(t), 0.65 * sin(t), 0.8 * sin(t), 0.108, 0.108, 0xffefdb);
        }
        for (let i = 0; i < res * res; i++) {
          const a = i * 2.4 + t,
            h = hash(i + seed);
          const r = planet ? 0.69 + h * 0.36 : 0.34 + h * h * 0.77;
          if (planet && h > 0.5 && h < 0.59) continue;
          let y = r * sin(a) * 0.24;
          if (!planet) y += (0.21 + 0.13 * cos(a + t) * m) * sin(a) * (1 - h);
          point(r * cos(a), y + r * cos(a) * 0.26, r * sin(a), 0.9 - 0.52 * h + 0.12 * sin(a * 5 + h * 9));
        }
        if (!planet) sphere(0, 0, 0, 0.32, 0.32, 0x000000);
        break;
      }
      case 'Tree': {
        for (let i = 0; i < res * res; i++) {
          const h = hash(i),
            a = i * 2.4 + t;
          const r = (1 - h) * (0.42 + 0.25 * ((h * 5) % 1));
          point(
            cos(a) * r,
            h * 1.5 - 0.73,
            sin(a) * r,
            0.42 + h * 0.4 + 0.17 * sin(a * 4),
            hash(i + seed) < 0.015 ? 0xffbc55 : -1,
          );
        }
        for (let i = 0; i < 600; i++) {
          const a = tau * hash(i),
            r = hash(-i) * (0.1 + 0.047 * cos(a * 5));
          point(r * sin(a), 0.81 + r * cos(a), 0, 1, 0xffed81);
          point(0.07 * cos(a), -0.93 + 0.22 * hash(-i), 0.07 * sin(a), 0.65, 0xff975d);
        }
        break;
      }
      case 'DNA':
        for (let j = 0; j < res * 2; j++) {
          const y = j / res - 1,
            a = 6 * y + t;
          for (const side of [-1, 1]) {
            for (let k = 0; k < 24; k++) {
              const r = side * 0.41 + 0.066 * cos(k);
              point(r * cos(a), y, r * sin(a) + 0.065 * sin(k), 0.65 + 0.2 * sin(k), side > 0 ? 0xff80d8 : 0x65ecff);
            }
          }
          if (j % Math.round(res / 10) === 0)
            for (let k = -40; k <= 40; k++) point(k * 0.01 * cos(a), y, k * 0.01 * sin(a), 0.5);
        }
        break;
      case 'Donut':
      case 'Knot':
        for (let i = 0; i < res * 4; i++) {
          const a = (tau * i) / (res * 4),
            knot = scene === 'Knot';
          for (let j = 0; j < res / 3; j++) {
            const v = (tau * j * 3) / res;
            const r = knot ? 0.62 + 0.25 * cos(3 * a) + 0.135 * cos(v) : 0.64 + 0.3 * cos(v);
            const y = r * sin(knot ? 2 * a : a),
              z = knot ? 0.39 * sin(3 * a) + 0.135 * sin(v) : 0.3 * sin(v);
            const q = 0.54 + 0.29 * m * sin(t);
            point(
              r * cos(knot ? 2 * a : a),
              y * cos(q) - z * sin(q),
              y * sin(q) + z * cos(q),
              0.61 + 0.24 * sin(v) + 0.17 * sin(a * 4 - t),
            );
          }
        }
        break;
      case 'Crystal':
        for (let i = 0; i < res * res; i++) {
          const y = hash(i) * 2 - 1,
            side = i % 6,
            a = (tau * side) / 6 + 0.19;
          const x = hash(-i),
            r = 0.6 * (1 - abs(y));
          point(
            r * (cos(a) + x * (cos(a + PI / 3) - cos(a))),
            y,
            r * (sin(a) + x * (sin(a + PI / 3) - sin(a))),
            0.54 + 0.32 * sin(a * 2 + t + Math.sign(y)) + 0.14 * x,
          );
        }
        break;
      case 'Galaxy':
        for (let i = 0; i < res * res * 0.5; i++) {
          const r = hash(i),
            a = 5 * r + ((i % 4) * PI) / 2 + (hash(i + seed + 1) - 0.5) * 0.6 + t;
          point(r * cos(a), 0.7 * r * sin(a) + 0.05 * sin(i), 0.55 * r * sin(a), 1 - 0.59 * r);
        }
        break;
      default:
        extrude(p, input);
        for (let i = 0; i < relief.length; i += 5) {
          point(relief[i], relief[i + 1] + bob, relief[i + 2], relief[i + 3], relief[i + 4]);
        }
    }
    for (let i = 0; i < p.particles * n * 0.16; i++) {
      const a = hash(i + seed) * tau + t;
      point(
        (hash(i * 3) - 0.5) * 4 + cos(a) * 0.13,
        (hash(-i) - 0.5) * 2.6 + sin(a) * 0.14,
        -1.4,
        0.27 + 0.19 * sin(a),
      );
    }
    const ramp = ramps[p.charset];
    const swatch =
      p.palette === 'Mono' ? [p.ink] : (colors[p.palette === 'Scene Colors' ? scene : p.palette] ?? colors.Text!);
    const palette = swatch.map(parse);
    if (glyphs.width !== W || glyphs.height !== H) {
      glyphs.width = W;
      glyphs.height = H;
    }
    const bw = max(1, floor(W / 6)), bh = max(1, floor(H / 6));
    if (bloom.width !== bw || bloom.height !== bh) {
      blurred.width = bloom.width = bw;
      blurred.height = bloom.height = bh;
    }
    g.clearRect(0, 0, W, H);
    g.font = 'bold ' + (H / rows) * 0.99 + 'px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      if (depth[i] === -Infinity || (ink[i] === 0 && scene === 'Black Hole')) continue;
      const l = value[i];
      const v = clamp(l + (hash(i + seed) - 0.5) * 0.35);
      const at = v * (palette.length - 1),
        k = floor(at);
      const original = ink[i] >= 0 && p.palette === 'Scene Colors';
      const a = original ? ink[i] : palette[k],
        b = original ? ink[i] : palette[min(palette.length - 1, k + 1)];
      const brightness = p.brightness * (0.44 + 0.77 * l);
      const c = (s: number) =>
        min(255, floor((channel(a, s) + (channel(b, s) - channel(a, s)) * (at - k)) * brightness));
      g.fillStyle = 'rgb(' + c(16) + ',' + c(8) + ',' + c(0) + ')';
      grid[i] = ramp[min(ramp.length - 1, floor(v * ramp.length))];
      g.fillText(grid[i], (((i % cols) + 0.5) * W) / cols, ((floor(i / cols) + 0.55) * H) / rows);
    }
    ctx.fillStyle = p.background;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    const hue = 'hue-rotate(' + p.hue + 'deg)';
    if (p.glow) {
      b.clearRect(0, 0, bw, bh);
      b.drawImage(glyphs, 0, 0, bw, bh);
      blur.clearRect(0, 0, bw, bh);
      blur.filter = 'blur(' + (cell * 0.85) / 6 + 'px) ' + hue;
      blur.drawImage(bloom, 0, 0);
      ctx.globalAlpha = p.glow;
      ctx.drawImage(blurred, 0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (p.hue) ctx.filter = hue;
    ctx.drawImage(glyphs, 0, 0);
    ctx.restore();
  }
  function text(transparent: boolean) {
    return Array.from({ length: rows }, (_, i) => {
      const row = grid.slice(i * cols, (i + 1) * cols).join('');
      return transparent ? row.trimEnd() : row;
    }).join('\n');
  }
  return { draw, text, glyphs };
}
