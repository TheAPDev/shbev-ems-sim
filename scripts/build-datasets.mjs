// Converts the raw drive-cycle files in data/raw into src/data/driveCycles.json.
// The raw files are kept byte-for-byte as downloaded; their SHA-256 is recorded so
// provenance can be re-verified. Run: npm run data:build
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const MPH_TO_KMH = 1.609344;
const RETRIEVED = '2026-10-13';

const JRC = {
  publisher: 'European Commission Joint Research Centre (JRC), wltp reference implementation',
  license: 'EUPL-1.1 (repository licence); cycle values originate from UNECE GTR No. 15',
  sourceNote: 'Values extracted by JRC from UNECE Global Technical Regulation No. 15 (WLTP). Repository commit 18650f372044371ed994a161a93473a75e76d2a9.',
};
const EPA = {
  publisher: 'U.S. Environmental Protection Agency',
  license: 'U.S. Government work (public domain)',
  sourceNote: 'EPA dynamometer driving schedule; speed converted from mph to km/h (×1.609344).',
};

const specs = [
  { key: 'wltc_class1', file: 'V_class1.txt', parse: 'wltc', name: 'WLTC Class 1',
    description: 'Worldwide harmonized Light vehicles Test Cycle for low-power vehicles (PMR ≤ 22 W/kg). Low–Medium–Low phases.',
    url: 'https://raw.githubusercontent.com/JRCSTU/wltp/master/wltp/cycles/V_class1.txt', ...JRC },
  { key: 'wltc_class3b', file: 'V_class3b.txt', parse: 'wltc', name: 'WLTC Class 3b',
    description: 'Worldwide harmonized Light vehicles Test Cycle for passenger cars (PMR > 34 W/kg, v_max ≥ 120 km/h). Low–Medium–High–Extra-high phases.',
    url: 'https://raw.githubusercontent.com/JRCSTU/wltp/master/wltp/cycles/V_class3b.txt', ...JRC },
  { key: 'epa_udds', file: 'uddscol.txt', parse: 'epa', name: 'EPA UDDS (urban)',
    description: 'Urban Dynamometer Driving Schedule (FTP-72 city cycle).',
    url: 'https://www.epa.gov/sites/default/files/2015-10/uddscol.txt', ...EPA },
  { key: 'epa_hwfet', file: 'hwycol.txt', parse: 'epa', name: 'EPA HWFET (highway)',
    description: 'Highway Fuel Economy Test driving schedule.',
    url: 'https://www.epa.gov/sites/default/files/2015-10/hwycol.txt', ...EPA },
];

const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

const out = specs.map((s) => {
  const raw = readFileSync(new URL(`../data/raw/${s.file}`, import.meta.url));
  const text = raw.toString('utf8');
  let speeds;
  if (s.parse === 'wltc') {
    speeds = text.split(/\s+/).filter(Boolean).map(Number);
  } else {
    speeds = text.split(/\r?\n/).slice(2).filter((l) => l.trim())
      .map((l) => round(Number(l.trim().split(/\s+/)[1]) * MPH_TO_KMH, 4));
  }
  if (speeds.some((v) => !Number.isFinite(v))) throw new Error(`non-numeric value in ${s.file}`);
  const { file, parse, ...meta } = s;
  return {
    ...meta,
    rawFile: `data/raw/${file}`,
    sha256: createHash('sha256').update(raw).digest('hex'),
    retrievedOn: RETRIEVED,
    sampleIntervalS: 1,
    provenance: 'reference_standard',
    speedKmh: speeds,
  };
});

writeFileSync(new URL('../src/data/driveCycles.json', import.meta.url), JSON.stringify(out, null, 0) + '\n');
for (const c of out) {
  const km = c.speedKmh.reduce((a, b) => a + b, 0) / 3600;
  console.log(`${c.key}: ${c.speedKmh.length} samples, ${km.toFixed(3)} km`);
}
