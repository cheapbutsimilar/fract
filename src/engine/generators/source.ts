import { loopPhase, type SourceSettings } from '../../state/media';
import { createAscii } from './ascii3d';
import { createHypnotic } from './hypnotic';

// One lazy canvas per context type. Never allocate a WebGL context per edit or export.
export class ProceduralSource {
  private asciiCanvas = document.createElement('canvas');
  private patternCanvas = document.createElement('canvas');
  private pattern?: ReturnType<typeof createHypnotic>;
  readonly ascii = createAscii(this.asciiCanvas);
  canvas = this.asciiCanvas;
  photo: HTMLCanvasElement | null = null;
  outline: HTMLCanvasElement | null = null;
  private last?: SourceSettings;
  private time = -1;

  constructor() {
    this.patternCanvas.addEventListener('webglcontextlost', e => e.preventDefault());
    this.patternCanvas.addEventListener('webglcontextrestored', () => {
      this.pattern = undefined;
      this.last = undefined;
    });
  }
  get input() {
    return this.last?.ascii3d.scene === 'SVG' ? this.outline : this.photo;
  }
  render(settings: SourceSettings, seconds: number, width: number, height: number) {
    if (settings === this.last && seconds === this.time) return false;
    const ascii = settings.mode === 'ascii3d';
    const canvas = ascii ? this.asciiCanvas : this.patternCanvas;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const phase = loopPhase(seconds, settings.duration);
    if (ascii) {
      const p = settings.ascii3d;
      this.ascii.draw(p, phase, p.scene === 'SVG' ? this.outline : this.photo);
    } else {
      this.pattern ??= createHypnotic(canvas);
      this.pattern(settings.hypnotic, phase, this.photo);
    }
    this.canvas = canvas;
    this.last = settings;
    this.time = seconds;
    return true;
  }
}
