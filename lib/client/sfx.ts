'use client';
/** Tiny synthesized sound effects (no files, no network). */
let ctx: AudioContext | null = null;
const ac = () => (ctx ??= new AudioContext());

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.12, delay = 0, slide?: number) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  const t = c.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  correct() {
    tone(660, 0.12, 'triangle', 0.14);
    tone(990, 0.22, 'triangle', 0.12, 0.09);
  },
  wrong() {
    tone(200, 0.25, 'sawtooth', 0.05, 0, 140);
  },
  pop() {
    tone(500, 0.08, 'sine', 0.08, 0, 900);
  },
  drop(i = 0) {
    tone(700 - i * 30, 0.15, 'sine', 0.05, i * 0.07, 300);
  },
  tick() {
    tone(1200, 0.03, 'square', 0.02);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, i * 0.1));
  },
  unlock() {
    void ac().resume();
  },
};
