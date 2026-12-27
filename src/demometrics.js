'use strict';

/**
 * Calm demo curves for the server preview. These values are generated from the
 * sample server data (id, memory, disk) with a fixed seed. They are NOT
 * measurements and every place that shows them labels them as demo.
 * Same server always gives the same curve.
 */

const POINTS = 24;

const METRICS = [
  { key: 'cpu', label: 'CPU load', base: 22, span: 10, amplitude: 5, drift: 0.34 },
  { key: 'ram', label: 'Memory', base: 38, span: 12, amplitude: 3, drift: 0.22 },
  { key: 'disk', label: 'Disk', base: 26, span: 12, amplitude: 1.2, drift: 0.12 },
];

function hashInt(text) {
  let hash = 2166136261;
  const str = String(text);
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function sizeOffset(server, key) {
  // Use the sample server sizes so each sample server gets its own baseline.
  const raw = key === 'ram' ? server.memory : key === 'disk' ? server.disk : '';
  const gb = parseInt(raw, 10);
  if (!Number.isFinite(gb) || gb <= 0) return 0;
  return (gb % 5) * 1.6;
}

function demoSeries(server, metric, points = POINTS) {
  const id = server && server.id ? server.id : 'demo';
  const seed = hashInt(`${id}:${metric.key}`);
  const base = metric.base + ((seed % 100) / 100) * metric.span + sizeOffset(server || {}, metric.key);
  const amp = metric.amplitude * (0.85 + ((seed >>> 8) % 100) / 400);
  const phase = (((seed >>> 16) % 360) * Math.PI) / 180;
  const values = [];
  for (let i = 0; i < points; i += 1) {
    const wave = Math.sin(phase + i * metric.drift) * amp + Math.sin(phase * 0.5 + i * metric.drift * 2.1) * amp * 0.28;
    values.push(Math.round(clamp(base + wave, 4, 96) * 10) / 10);
  }
  return values;
}

function metricNote(server, key) {
  if (key === 'ram') return `Demo curve · ${server.memory} allocated when live`;
  if (key === 'disk') return `Demo curve · ${server.disk} volume when live`;
  return 'Demo curve · sample values, not measured';
}

function demoMetrics(server) {
  return METRICS.map((metric) => {
    const series = demoSeries(server, metric);
    return {
      key: metric.key,
      label: metric.label,
      unit: '%',
      series,
      latest: Math.round(series[series.length - 1]),
      note: metricNote(server || {}, metric.key),
      demo: true,
    };
  });
}

/**
 * Turn a series into SVG points for a 100 x 28 box (stretched by the viewBox).
 * The y range is fitted to the series (clamped to 0..100) so the curve stays
 * readable without pretending to be a measured axis.
 */
function sparkGeometry(series, { width = 100, height = 28, pad = 3 } = {}) {
  const values = Array.isArray(series) && series.length > 1 ? series : [0, 0];
  const low = clamp(Math.min(...values) - 3, 0, 100);
  const high = clamp(Math.max(...values) + 3, low + 6, 100);
  const stepX = (width - pad * 2) / (values.length - 1);
  const points = values.map((value, i) => {
    const x = pad + i * stepX;
    const y = height - pad - ((value - low) / (high - low)) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = points.join(' ');
  const area = `${line} ${(width - pad).toFixed(1)},${(height - pad).toFixed(1)} ${pad.toFixed(1)},${(height - pad).toFixed(1)}`;
  return { line, area, width, height };
}

module.exports = { demoSeries, demoMetrics, sparkGeometry, METRICS, POINTS };
