import type { Mode } from "./voice/voice.ts";

/** Quantos volumes passados se guardam: é por eles que cada sílaba se afasta do disco. */
const PAST = 32;
const PAST_STEP = 0.022;
/** À espera quase nada mexe, e a página fica aberta o dia todo. */
const CALM_FPS = 20;
const TURN = Math.PI * 2;
/** A luz é difusa: mais pontos do que isto só gastam bateria. */
const MAX_PIXELS = 900;

const VERTEX = `#version 300 es
in vec2 at; void main(){ gl_Position=vec4(at,0.,1.); }`;

/**
 * size: tela em pontos; time: segundos; turn: volta do ponto de luz; state: quanto há de espera,
 * escuta, pensamento e fala (soma 1); voice: volume da pessoa e do ASTRO; past: volumes recentes.
 */
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size; uniform float time,turn; uniform vec4 state; uniform vec2 voice; uniform float past[${PAST}]; out vec4 color;
float heard(float x){ x=clamp(x,0.,.999)*${PAST - 1}.; int i=int(x); return mix(past[i],past[i+1],fract(x)); }
float hash(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float cloud(vec3 p){ return .55*noise(p)+.28*noise(p*2.1+7.)+.17*noise(p*4.3+3.); }
void main(){
  vec2 p=(gl_FragCoord.xy*2.-size)/min(size.x,size.y); float r=length(p)+1e-5; vec2 dir=p/r;
  float edge=.40+.008*sin(time*.9)*state.x+.035*voice.x*state.y, d=r-edge;
  float outside=smoothstep(0.,max(.007,3./size.x),d);

  // A coroa: raios de comprimento desigual, que ondulam devagar.
  float broad=cloud(vec3(dir*1.5,r*.6-time*.10));
  float rays=cloud(vec3(dir*(5.+broad*2.),r*1.4-time*.28));
  float fine=cloud(vec3(dir*11.,r*.9-time*.12)); fine*=fine;
  float reach=.075+.035*state.y+.03*state.z+.045*state.w+.10*voice.y*state.w+.06*voice.x;
  float corona=exp(-max(d,0.)/(reach*(.35+2.*broad*broad)))*(.35+1.1*rays+1.3*fine)*(1.-.35*state.w);
  // A falar, cada sílaba afasta-se do disco. A ouvir, a voz da pessoa é puxada para ele.
  corona+=state.w*pow(heard(d/.55),1.5)*(.12+.75*rays*rays+.5*fine)*exp(-max(d,0.)*3.2)*smoothstep(0.,.05,d);
  corona+=state.y*heard(1.-d/.42)*smoothstep(.45,.05,d)*(.22+.3*fine);

  // O ponto de luz na borda, que a pensar dá voltas e deixa rasto.
  float angle=atan(p.y,p.x), where=.72+turn, behind=mod(where-angle,${TURN});
  float trail=state.z*exp(-behind*1.1)*exp(-abs(d)*16.)*1.5;
  float ring=exp(-abs(d-.004)*130.)*(.30+.9*state.y*(.5+voice.x)+.25*state.w+.5*pow(max(0.,cos(angle-where)),3.)*(1.-state.y));
  vec2 q=p-edge*vec2(cos(where),sin(where)); float j=length(q);
  float bead=(1.-.75*state.y)*(.0022/(j*j+.0009)+.25*exp(-j*9.)+.10*exp(-abs(q.x*dir.y-q.y*dir.x)*60.)*exp(-j*5.));

  vec3 pearl=vec3(1.,.965,.93), ember=vec3(1.,.36,.30);
  vec3 c=mix(ember,pearl,smoothstep(.02,.75,corona))*corona+ember*ring*.9+pearl*ring*.6+mix(ember,pearl,.6)*trail;
  c=c*outside+pearl*bead*mix(.35,1.,outside);
  c=1.-exp(-c*smoothstep(1.,.72,r)*1.35);
  color=vec4(c,max(max(max(c.r,c.g),c.b),1.-outside));
}`;

type Weights = [waiting: number, hearing: number, thinking: number, speaking: number];
const WEIGHTS: Readonly<Record<Mode, Weights>> = {
  off: [1, 0, 0, 0], waiting: [1, 0, 0, 0], blocked: [1, 0, 0, 0], elsewhere: [1, 0, 0, 0],
  open: [0.5, 0.5, 0, 0], hearing: [0, 1, 0, 0], starting: [0, 0, 1, 0], thinking: [0, 0, 1, 0], speaking: [0, 0, 0, 1],
};

/** Tira o ruído de fundo e dá mais corpo às sílabas fortes. */
export const swell = (level: number): number => Math.max(0, (level - 0.2) / 0.8) ** 1.6;

export interface Levels { readonly person: number; readonly astro: number }

/** O que a animação sabe de si entre duas imagens. Não depende do ecrã, para se poder testar. */
export class Motion {
  time = 3;
  turn = 0;
  person = 0;
  astro = 0;
  weights: Weights = [1, 0, 0, 0];
  readonly past = new Float32Array(PAST);
  #since = 0;

  /** Avança `elapsed` segundos. Com `still`, muda de estado sem se mexer. */
  step(elapsed: number, mode: Mode, levels: Levels, still: boolean): void {
    const target = WEIGHTS[mode];
    if (still) {
      this.weights = [...target];
      this.person = this.astro = this.turn = 0;
      this.past.fill(0);
      return;
    }
    const ease = (speed: number) => 1 - Math.exp(-elapsed * speed);
    this.time += elapsed;
    this.weights = this.weights.map((w, i) => w + (target[i]! - w) * ease(5)) as Weights;
    const person = swell(levels.person) * (mode === "hearing" ? 1 : 0.25);
    const astro = mode === "speaking" ? swell(levels.astro) : 0;
    // Sobe depressa com a sílaba e desce mais devagar.
    this.person += (person - this.person) * ease(person > this.person ? 22 : 9);
    this.astro += (astro - this.astro) * ease(astro > this.astro ? 22 : 9);
    if (target[2]) this.turn += elapsed * 3.2;
    // Depois de pensar, o ponto de luz volta ao seu lugar pelo caminho mais curto.
    else if (!target[3]) this.turn += (Math.round(this.turn / TURN) * TURN - this.turn) * ease(2);
    for (this.#since += elapsed; this.#since >= PAST_STEP; this.#since -= PAST_STEP) {
      this.past.copyWithin(1, 0);
      this.past[0] = mode === "hearing" ? this.person : this.astro;
    }
  }
}

/** Desenha o eclipse em `canvas` até se chamar o que devolve. Devolve `undefined` se o navegador não tiver WebGL 2. */
export function animate(canvas: HTMLCanvasElement, mode: () => Mode, levels: () => Levels): (() => void) | undefined {
  const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "low-power" });
  if (!gl) return undefined;
  const motion = new Motion();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let draw = gl.isContextLost() ? undefined : prepare(gl);
  let frame = 0;
  let last = 0;

  const next = (now: number) => {
    frame = requestAnimationFrame(next);
    const current = mode();
    const calm = reduced.matches || (WEIGHTS[current][0] === 1 && motion.weights[0] > 0.99);
    // A folga evita saltar imagens que chegam uns milésimos antes.
    if (calm && now - last < 1000 / CALM_FPS - 4) return;
    motion.step(Math.min(0.1, (now - last) / 1000), current, levels(), reduced.matches);
    last = now;
    draw?.(motion);
  };
  // O iPhone retira a placa gráfica às páginas que ficam em segundo plano.
  const lost = (event: Event) => { event.preventDefault(); draw = undefined; };
  const restored = () => { draw = prepare(gl); };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  frame = requestAnimationFrame(next);
  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
  };
}

function prepare(gl: WebGL2RenderingContext): (motion: Motion) => void {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "at");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`eclipse: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [size, time, turn, state, voice, past] = [at("size"), at("time"), at("turn"), at("state"), at("voice"), at("past")];
  const canvas = gl.canvas as HTMLCanvasElement;

  return ({ time: now, turn: angle, weights, person, astro, past: levels }) => {
    const side = Math.min(MAX_PIXELS, Math.round(canvas.clientWidth * devicePixelRatio));
    if (!side) return;
    if (canvas.width !== side) canvas.width = canvas.height = side;
    gl.viewport(0, 0, side, side);
    gl.uniform2f(size, side, side);
    gl.uniform1f(time, now);
    gl.uniform1f(turn, angle);
    gl.uniform4fv(state, weights);
    gl.uniform2f(voice, person, astro);
    gl.uniform1fv(past, levels);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
