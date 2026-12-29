const fs = require('node:fs');
const path = require('node:path');

// Invoke the application's own pure Canvas drawing function in Chromium.
async function renderCanvas(page, id, fixture, root, evidence) {
  if (id !== 'pomodoro-stats') return null;
  const prefix = 'subpackages/productivity/pomodoro-stats/';
  const read = name => {
    const file = prefix + name, source = fs.readFileSync(path.join(root, file), 'utf8');
    evidence.set(file, source);
    return source;
  };
  return page.evaluate(({ source, formatter, fixture }) => {
    const duration = { exports: {} };
    new Function('module', 'exports', formatter)(duration, duration.exports);
    const chart = { exports: {} };
    new Function('module', 'exports', 'require', source)(chart, chart.exports, name => {
      if (name !== './duration-formatter') throw Error('Unexpected chart dependency: ' + name);
      return duration.exports;
    });
    const canvas = document.querySelector('#trend-bars-canvas');
    if (!canvas) throw Error('Actual statistics trend canvas is missing.');
    const rect = canvas.getBoundingClientRect(), dpr = devicePixelRatio;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    chart.exports.renderTrendBars(ctx, { trends: fixture.trends, rect, themeMode: fixture.themeMode, selectedDate: fixture.selectedDate, progress: 1 });
    if (!ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)) throw Error('Statistics canvas stayed empty.');
    return { adapter: 'Actual renderTrendBars, progress=1', width: canvas.width, height: canvas.height };
  }, { source: read('trend-chart.js'), formatter: read('duration-formatter.js'), fixture });
}
module.exports = { renderCanvas };
