import { clampParameter } from './model.js';

const breathId = 'ParamBreath';
const eyelids = ['ParamEyeLOpen', 'ParamEyeROpen'];
const head = [
  ['ParamAngleX', 0.14],
  ['ParamAngleY', 0.09],
  ['ParamAngleZ', 0.055],
];
const gaze = [
  ['ParamEyeBallX', 0.17],
  ['ParamEyeBallY', 0.11],
];
const body = [
  ['ParamBodyAngleX', 0.12],
  ['ParamBodyAngleY', 0.08],
  ['ParamBodyAngleZ', 0.1],
  ['ParamArmRA', 0.15],
  ['ParamArmLA', 0.15],
];
const randomIds = [...head, ...gaze, ...body].map(([id]) => id).concat(eyelids);
const frameInterval = 1000 / 30;

function smoothStep(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function drift(axes, minDuration, maxDuration, travelShare) {
  let from = axes.map(() => 0),
    target = from,
    start = 0,
    nextTarget = 0;
  return (time) => {
    if (time >= nextTarget) {
      from = target;
      target = axes.map(([, span]) => (2 * Math.random() - 1) * span);
      start = time;
      nextTarget = start + minDuration + Math.random() * (maxDuration - minDuration);
    }
    const blend = smoothStep((time - start) / ((nextTarget - start) * travelShare));
    return axes.map(([id], i) => [id, from[i] + (target[i] - from[i]) * blend]);
  };
}

function randomMotion(start) {
  const moveHead = drift(head, 1700, 3300, 0.65),
    moveGaze = drift(gaze, 1000, 2600, 0.35),
    moveBody = drift(body, 2600, 4600, 0.65),
    blinkDuration = 270,
    blinkDelay = () => 2600 + Math.random() * 2800;
  let nextBlink = blinkDelay();
  return (now) => {
    const time = now - start;
    if (time >= nextBlink + blinkDuration) nextBlink = time + blinkDelay();
    const blink = time < nextBlink ? 0 : Math.sin((Math.PI * (time - nextBlink)) / blinkDuration) ** 2;
    return { offsets: [...moveHead(time), ...moveGaze(time), ...moveBody(time)], blink };
  };
}

const sampledValue = (parameter, value) => clampParameter(parameter, Math.round(value * 1000) / 1000);

export class MotionPreview {
  constructor(parameters, defaults, onPose) {
    this.parameters = new Map(parameters.map((parameter) => [parameter.id, parameter]));
    this.defaults = defaults;
    this.manual = { ...defaults };
    this.onPose = onPose;
    this.active = new Set();
    this.breathStart = null;
    this.random = null;
    this.paused = false;
    this.time = 0;
    this.frame = 0;
    this.lastTick = null;
    this.nextSample = 0;
    this.tick = this.tick.bind(this);
  }

  hasBinding(id) {
    const parameter = this.parameters.get(id);
    return this.active.has(id) && parameter && parameter.max > parameter.min;
  }

  isAvailable(mode) {
    return mode === 'breath' ? this.hasBinding(breathId) : randomIds.some((id) => this.hasBinding(id));
  }

  isEnabled(mode) {
    return mode === 'breath' ? this.breathStart !== null : this.random !== null;
  }

  setActive(active) {
    this.active = active;
    if (!this.isAvailable('breath')) this.breathStart = null;
    if (!this.isAvailable('random')) this.random = null;
    this.refresh();
  }

  toggle(mode) {
    const start = !this.isEnabled(mode) && this.isAvailable(mode);
    if (mode === 'breath') this.breathStart = start ? this.time : null;
    else this.random = start ? randomMotion(this.time) : null;
    this.refresh();
  }

  setPaused(paused) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused) {
      if (this.breathStart !== null) this.breathStart = this.time;
      if (this.random) this.random = randomMotion(this.time);
    }
    this.refresh();
  }

  setManual(changes) {
    Object.assign(this.manual, changes);
    this.paint();
  }

  reset() {
    this.manual = { ...this.defaults };
    this.breathStart = null;
    this.random = null;
    this.refresh();
  }

  paint() {
    if (this.paused || (this.breathStart === null && !this.random)) {
      this.onPose(this.manual);
      return;
    }
    const values = { ...this.manual };
    if (this.breathStart !== null) {
      const parameter = this.parameters.get(breathId),
        base = this.manual[breathId],
        endpoint = base <= (parameter.min + parameter.max) / 2 ? parameter.max : parameter.min,
        progress = (1 - Math.cos((2 * Math.PI * (this.time - this.breathStart)) / 4000)) / 2;
      if (progress) values[breathId] = sampledValue(parameter, base + (endpoint - base) * progress);
    }
    if (this.random) {
      const { offsets, blink } = this.random(this.time);
      for (const [id, offset] of offsets) {
        if (!offset || !this.hasBinding(id)) continue;
        const p = this.parameters.get(id);
        values[id] = sampledValue(p, this.manual[id] + offset * (p.max - p.min));
      }
      if (blink) {
        for (const id of eyelids) {
          if (!this.hasBinding(id)) continue;
          const p = this.parameters.get(id),
            open = this.manual[id];
          values[id] = sampledValue(p, open + (p.min - open) * blink);
        }
      }
    }
    this.onPose(values);
  }

  refresh() {
    this.paint();
    if (!this.paused && (this.breathStart !== null || this.random)) {
      if (!this.frame) this.frame = requestAnimationFrame(this.tick);
    } else {
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.lastTick = null;
    }
  }

  tick(timestamp) {
    if (this.lastTick === null) {
      this.lastTick = timestamp;
      this.nextSample = timestamp;
    }
    this.time += Math.min(100, timestamp - this.lastTick);
    this.lastTick = timestamp;
    if (timestamp >= this.nextSample) {
      this.nextSample = timestamp + frameInterval - 0.75;
      this.paint();
    }
    this.frame = requestAnimationFrame(this.tick);
  }
}
