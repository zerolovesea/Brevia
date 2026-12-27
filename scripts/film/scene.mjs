export const fps = 24;
export const duration = 12;
export const panel = { width: 1280, height: 800 };

const modulo = (t) => ((t % duration) + duration) % duration;
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (start, end, t) => {
  const k = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return k * k * (3 - 2 * k);
};

export const previews = [
  { time: 42 / fps, name: '01-live-transcript' },
  { time: 100 / fps, name: '02-speaker' },
  { time: 172 / fps, name: '03-ai-writing' },
  { time: 231 / fps, name: '04-ai-summary' },
];

const opening = { aim: [313, 301], focus: [182, 260], distance: 645, elevation: 54, azimuth: -17 };

// x、y 均为 1280 × 800 的界面坐标，焦平面跟随发言和纪要。
const beats = [
  { time: 0, ...opening },
  { time: 0.9, ...opening },
  { time: 1.7, aim: [338, 351], focus: [319, 366], distance: 662, elevation: 54, azimuth: -17 },
  { time: 2.73, aim: [340, 355], focus: [320, 368], distance: 674, elevation: 54, azimuth: -17 },
  { time: 3.19, aim: [326, 429], focus: [189, 433], distance: 662, elevation: 53, azimuth: -16.7 },
  { time: 4.35, aim: [326, 429], focus: [189, 433], distance: 662, elevation: 53, azimuth: -16.7 },
  { time: 5.45, aim: [352, 516], focus: [312, 542], distance: 680, elevation: 54, azimuth: -17 },
  { time: 6.58, aim: [360, 301], focus: [412, 260], distance: 685, elevation: 55, azimuth: -17.7 },
  { time: 7.41, aim: [365, 305], focus: [415, 260], distance: 685, elevation: 55, azimuth: -17.7 },
  { time: 8.23, aim: [365, 305], focus: [415, 260], distance: 685, elevation: 55, azimuth: -17.7 },
  { time: 9.01, aim: [365, 407], focus: [348, 415], distance: 685, elevation: 55, azimuth: -17.7 },
  { time: 9.8, aim: [369, 418], focus: [351, 419], distance: 678, elevation: 54, azimuth: -17 },
  { time: 10.75, aim: [350, 507], focus: [265, 536], distance: 670, elevation: 54, azimuth: -17 },
  { time: 11.2, aim: [350, 508], focus: [265, 536], distance: 670, elevation: 54, azimuth: -17 },
  { time: duration, ...opening },
];

export function shotAt(seconds) {
  const time = modulo(seconds);
  const i = beats.findIndex((beat) => beat.time > time);
  const a = beats[i - 1];
  const b = beats[i];
  const k = smooth(a.time, b.time, time);
  const turn = (time / duration) * Math.PI * 2;
  const rise = smooth(0, 0.6, time) * (1 - smooth(11.2, duration, time));
  return {
    aim: a.aim.map((point, axis) => mix(point, b.aim[axis], k)),
    focus: a.focus.map((point, axis) => mix(point, b.focus[axis], k)),
    distance: mix(a.distance, b.distance, k) + 3.2 * Math.sin(turn),
    elevation: mix(a.elevation, b.elevation, k) + 0.32 * Math.sin(turn + 0.9),
    azimuth: mix(a.azimuth, b.azimuth, k) + 0.17 * Math.sin(turn + 2.1),
    exposure: mix(0.15, 1, rise),
    defocus: mix(6, 1, rise),
    seed: Math.round(time * fps) % (duration * fps),
  };
}

const lines = [
  {
    name: '林晓',
    time: '00:04',
    text: '让我们把第一次使用的流程再简化一些。',
    start: 0.64,
    end: 1.66,
  },
  {
    name: '陈默',
    time: '00:08',
    text: '同意。先让用户完成录音，再介绍更多功能。',
    start: 2.74,
    end: 4.12,
  },
  { name: '林晓', time: '00:12', text: '那周五之前，我来完成新版原型。', start: 4.53, end: 5.42 },
];

export function storyAt(seconds) {
  const t = modulo(seconds);
  const stage = t < 6.04 ? 'live' : t < 8.35 ? 'writing' : 'summary';
  const linesInView = lines.filter(({ start }) => t >= start);
  return {
    stage,
    timer: '00:' + String(4 + Math.min(9, Math.floor(t * 1.8))).padStart(2, '0'),
    speakers: linesInView.map(({ name, time, text, start, end }, index) => ({
      name: index === 1 && t < 3.87 ? '说话人 2' : name,
      time,
      text: text.slice(0, Math.ceil(text.length * smooth(start, end, t))),
      active: index === linesInView.length - 1,
    })),
    parts: t < 7.3 ? 1 : 2,
    verifying: t >= 7.72,
    ready: smooth(8.35, 8.9, t),
  };
}
