import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sample = JSON.parse(readFileSync(new URL('./synthetic-mortality.json', import.meta.url), 'utf8'));
const percent = (part, total) => (100 * part / total);
const precise = value => value.toFixed(1);
const integer = new Intl.NumberFormat('en-US');
const colors = ['#77849a', '#4a7139', '#7c629c'];

function svg(title, description, content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 220" role="img" aria-labelledby="title desc">
  <title id="title">${title}</title>
  <desc id="desc">Synthetic sample data. ${description}</desc>
  <style>
    text { font: 13px system-ui, sans-serif; fill: #37423a; }
    .small { font-size: 11px; fill: #57685c; }
    .value { font-weight: 650; }
  </style>
  <text class="small" x="16" y="19">SYNTHETIC SAMPLE DATA</text>
  ${content}
</svg>\n`;
}

function bars(title, rows, max) {
  const regions = rows.map(({ label, value, shown }, index) => {
    const y = 50 + index * 49;
    const barWidth = 260 * value / max;
    return `<g>
    <text x="16" y="${y + 17}">${label}</text>
    <rect x="179" y="${y}" width="260" height="24" rx="4" fill="#e8eee3"/>
    <rect x="179" y="${y}" width="${barWidth}" height="24" rx="4" fill="${colors[index]}"/>
    <text class="value" x="451" y="${y + 17}">${shown}</text>
  </g>`;
  });
  return svg(title, rows.map(({ label, shown }) => `${label} ${shown}.`).join(' '), regions.join('\n  '));
}

function flow() {
  const { allDeaths, cancerDeaths, includedDeaths } = sample.flow;
  const excluded = cancerDeaths - includedDeaths;
  const rows = [
    { label: 'All sample deaths', value: allDeaths },
    { label: 'Cancer deaths', value: cancerDeaths },
    { label: 'Included categories', value: includedDeaths },
  ].map(row => ({ ...row, shown: integer.format(row.value) }));
  return {
    summary: `Synthetic sample. Of ${rows[0].shown} sample deaths, ${cancerDeaths} were attributed to cancer. ${includedDeaths} met the sample inclusion rule and ${excluded} were excluded.`,
    evidence: `Sample artifact /demo/sample-flow.svg\nRerun with node demo/reproduce.mjs figure-1-flow.\nIncluded + excluded = ${includedDeaths} + ${excluded} = ${cancerDeaths}.`,
    svg: bars('Sample inclusion counts', rows, allDeaths),
  };
}

function trends() {
  const { womenByAge, years } = sample;
  const series = womenByAge.map(({ age, allDeaths, cancerDeaths }) => ({
    age,
    shares: cancerDeaths.map((value, index) => percent(value, allDeaths[index])),
  }));
  const x = year => 66 + (year - years[0]) * 460 / (years.at(-1) - years[0]);
  const y = share => 165 - share * 4.15;
  const grid = [0, 10, 20, 30].map(tick => `<g>
    <line x1="65" x2="527" y1="${y(tick)}" y2="${y(tick)}" stroke="#dce5dc"/>
    <text class="small" x="55" y="${y(tick) + 4}" text-anchor="end">${tick}%</text>
  </g>`);
  const paths = series.map(({ age, shares }, index) => {
    const points = shares.map((share, i) => `${x(years[i])},${y(share)}`);
    const dots = points.map(point => {
      const [cx, cy] = point.split(',');
      return `    <circle cx="${cx}" cy="${cy}" r="4" fill="${colors[index]}"/>`;
    });
    return `<g>
    <polyline points="${points.join(' ')}" stroke="${colors[index]}" stroke-width="2.5" fill="none"/>
${dots.join('\n')}
    <line x1="${66 + index * 133}" x2="${81 + index * 133}" y1="208" y2="208" stroke="${colors[index]}" stroke-width="2.5"/>
    <text class="small" x="${87 + index * 133}" y="212">Age ${age}</text>
  </g>`;
  });
  const ticks = years.map(year => `<text class="small" x="${x(year)}" y="185" text-anchor="middle">${year}</text>`);
  const values = series.map(({ age, shares }) => `Age ${age}: ${shares.map(value => `${precise(value)}%`).join(', ')}.`);
  return {
    summary: `Synthetic sample. Rebuilt Figure 2A’s cancer share of all deaths for three age groups over four sampled years. In the 15–49 group the sample share rose from ${precise(series[1].shares[0])}% to ${precise(series[1].shares.at(-1))}%.`,
    evidence: [
      'Sample chart /demo/sample-trends.svg',
      'Rerun with node demo/reproduce.mjs figure-2-trends.',
      `Sample years ${years.join(', ')}. Share = cancer deaths ÷ all deaths in the same group and year × 100.`,
      ...values,
    ].join('\n'),
    table: {
      rows: series.flatMap(({ age, shares }) => shares.map((share, index) => ({
        ageGroup: age,
        year: years[index],
        percent: Number(precise(share)),
      }))),
    },
    svg: svg('Sample cancer share of deaths by age', values.join(' '), [...grid, ...paths, ...ticks].join('\n  ')),
  };
}

function sites() {
  const { allCancerDeaths, namedSites, other } = sample.siteDeathsWomen50Plus2016;
  const rows = Object.entries(namedSites).map(([label, count]) => {
    const value = percent(count, allCancerDeaths);
    return { label, value, shown: `${precise(value)}%` };
  }).sort((a, b) => b.value - a.value).slice(0, 3);
  const remaining = Object.values(namedSites).reduce((sum, count) => sum + count, other) - allCancerDeaths;
  if (remaining !== 0) throw new Error('Sample site counts did not reconcile to all cancer deaths');
  const values = rows.map(({ label, shown }) => `${label} ${shown}`).join(', ');
  return {
    summary: `Synthetic sample. Ranked the leading cancer sites among women aged 50+ in the 2016 slice of Figure 3C. The three leading sample sites were ${values}.`,
    evidence: `Sample bars /demo/sample-sites.svg\nRerun with node demo/reproduce.mjs figure-3-sites.\nEach share uses all ${allCancerDeaths} cancer deaths as the denominator, including ${other} in Other. The ranking compares the named sites.`,
    svg: bars('Sample top cancer sites among women aged 50+', rows, 30),
  };
}

const taskRuns = new Map([
  ['figure-1-flow', flow],
  ['figure-2-trends', trends],
  ['figure-3-sites', sites],
]);

function getRun(taskId) {
  const run = taskRuns.get(taskId);
  if (!run) throw new Error(`Unknown sample task. Choose ${[...taskRuns.keys()].join(', ')}.`);
  return run();
}

export function runDemoTask(taskId) {
  const { summary, evidence } = getRun(taskId);
  return { summary, evidence };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [taskId, option, ...extra] = process.argv.slice(2);
    if (extra.length || (option !== undefined && option !== '--svg' && option !== '--table')) {
      throw new Error('Usage: node demo/reproduce.mjs <task-id> [--svg|--table]');
    }
    if (option === '--table') {
      const { table } = getRun(taskId);
      if (!table) throw new Error('The table artifact is available for figure-2-trends.');
      process.stdout.write(JSON.stringify(table, null, 2) + '\n');
    } else {
      process.stdout.write(option === '--svg' ? getRun(taskId).svg : JSON.stringify(runDemoTask(taskId), null, 2) + '\n');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
