'use strict';

const { esc } = require('./ui');
const { demoMetrics, sparkGeometry } = require('../demometrics');

function curveSvg(metric) {
  const geo = sparkGeometry(metric.series);
  const label = `Demo curve for ${metric.label}: about ${metric.latest}% (sample values, not measured)`;
  return `<svg class="spark-svg" viewBox="0 0 100 28" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><polygon class="spark-area" points="${geo.area}"/><polyline class="spark-line" points="${geo.line}"/></svg>`;
}

function sparkline(metric, { compact = false } = {}) {
  if (compact) {
    return `<div class="spark-mini">
      <span class="spark-mini-label mono">${esc(metric.label.split(' ')[0])}</span>
      ${curveSvg(metric)}
      <span class="spark-mini-value mono">${esc(String(metric.latest))}%</span>
    </div>`;
  }
  return `<div class="spark">
    <div class="spark-head">
      <span class="spark-label mono">${esc(metric.label)}</span>
      <span class="spark-pulse mono"><span class="status-dot status-dot--demo" aria-hidden="true"></span>Demo</span>
    </div>
    <div class="spark-body">
      ${curveSvg(metric)}
      <span class="spark-value mono">${esc(String(metric.latest))}%</span>
    </div>
    <p class="spark-note">${esc(metric.note)}</p>
  </div>`;
}

function serverSparkRow(server, { compact = false } = {}) {
  const metrics = demoMetrics(server);
  if (compact) {
    return `<div class="spark-row" role="group" aria-label="Demo resource curves for ${esc(server.name)}">${metrics
      .map((metric) => sparkline(metric, { compact: true }))
      .join('')}</div>`;
  }
  return `<div class="spark-grid">${metrics.map((metric) => sparkline(metric)).join('')}</div>`;
}

module.exports = { sparkline, serverSparkRow };
