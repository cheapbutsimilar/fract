// 프로덕션 빌드 회귀 — dist/ 를 그대로 띄워 Studio 캔버스가 빈 화면이 아닌지 확인한다.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

await build({ logLevel: 'warn' });
const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: false } });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.addInitScript(() => {
    sessionStorage.setItem('fract.entered', '1');
    const gl = (window.__gl = { sources: [], problems: [] });
    const proto = WebGL2RenderingContext.prototype;
    const { shaderSource, compileShader, linkProgram } = proto;
    proto.shaderSource = function (shader, source) {
      gl.sources.push(source);
      shaderSource.call(this, shader, source);
    };
    proto.compileShader = function (shader) {
      compileShader.call(this, shader);
      if (!this.getShaderParameter(shader, this.COMPILE_STATUS)) gl.problems.push(`compile: ${this.getShaderInfoLog(shader)}`);
    };
    proto.linkProgram = function (program) {
      linkProgram.call(this, program);
      if (!this.getProgramParameter(program, this.LINK_STATUS)) gl.problems.push(`link: ${this.getProgramInfoLog(program)}`);
    };
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      if (kind === 'webgl2') this.addEventListener('webglcontextlost', () => gl.problems.push('context lost'), { once: true });
      return getContext.call(this, kind, ...rest);
    };
  });
  await page.goto(server.resolvedUrls.local[0]);

  const canvas = page.locator('main canvas').first();
  const look = (name) => page.locator('aside').first().getByRole('button', { name, exact: true });
  /** 화면에 실제로 합성된 캔버스의 색 분포. 흰색·검은색 빈 화면은 색이 거의 하나뿐이다. */
  async function colors() {
    const png = (await canvas.screenshot()).toString('base64');
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      const counts = new Map();
      for (let i = 0; i < px.length; i += 4) {
        const key = `${px[i] >> 4},${px[i + 1] >> 4},${px[i + 2] >> 4}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return { distinct: counts.size, top: Math.max(...counts.values()) / (px.length / 4), px: Array.from(px) };
    }, png);
  }
  async function visible(label) {
    await page.waitForTimeout(500);
    const c = await colors();
    assert.ok(c.distinct > 24 && c.top < 0.6, `${label}: 빈 캔버스 (색 ${c.distinct}개, 최다 ${(c.top * 100).toFixed(0)}%)`);
    return c.px;
  }
  const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

  await page.getByText(/\d+ FPS/).first().waitFor();
  // 썸네일 생성기는 시작하자마자 모든 룩을 컴파일한다. 사용하지 않은 셰이더 하나도 앱 전체를 멈출 수 있다.
  await page.waitForFunction(() => window.__gl.sources.some((s) => s.includes('pentoneRamp')), null, { timeout: 60_000 });

  assert.equal(await look('Thermal Magpie').getAttribute('aria-pressed'), 'true', '기본 룩');
  const magpie = await visible('Thermal Magpie');
  const power = page.locator('[data-bypass-btn]');
  await power.click();
  const original = await visible('효과 OFF');
  assert.ok(distance(magpie, original) > 1, '효과 OFF 가 화면에 반영되지 않음');
  await power.click();
  await look('Resonance Pentone').click();
  const pentone = await visible('Resonance Pentone');
  assert.ok(distance(pentone, original) > 5, 'Resonance Pentone 이 화면에 반영되지 않음');

  const gl = await page.evaluate(() => window.__gl);
  assert.deepEqual(gl.problems, []);
  // SwiftShader 로는 Windows 의 HLSL 컴파일러(FXC) 오류를 볼 수 없으므로 오류를 낸 구문을 소스에서 막는다.
  const unsafe = gl.sources.flatMap((s) => s.match(/blendB\([^()]*\?[^()]*\)/g) ?? []);
  assert.deepEqual(unsafe, [], 'blendB 모드에 삼항식을 쓰면 ANGLE D3D11 에서 FXC 가 죽는다');
  assert.deepEqual(errors, []);
  console.log('dist ok');
} finally {
  await browser?.close();
  await server.close();
}
