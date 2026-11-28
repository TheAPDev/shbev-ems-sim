import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MODEL_VERSION_ID } from '../src/model/constants';
import { METRIC_DEFS } from '../src/model/metrics';
import { PARAMETER_DEFS, PRESETS } from '../src/model/parameters';
import { validateInputs } from '../src/model/validate';
import { delta } from '../src/lib/format';

const migrations = readdirSync(new URL('../supabase/migrations', import.meta.url)).sort()
  .map((f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')).join('\n');

describe('engine ↔ database reference data', () => {
  it('every metric key, parameter path, preset and the model version are present in the migrations', () => {
    for (const m of METRIC_DEFS) expect(migrations, `metric ${m.key}`).toContain(`('${m.key}',`);
    for (const p of PARAMETER_DEFS) expect(migrations, `parameter ${p.path}`).toContain(`('${p.path}',`);
    for (const p of PRESETS) expect(migrations, `preset ${p.key}`).toContain(`('${p.key}',`);
    expect(migrations).toContain(`'${MODEL_VERSION_ID}'`);
  });
  it('migrations never drop tables or truncate data', () => {
    expect(migrations).not.toMatch(/\bdrop\s+table\b/i);
    expect(migrations).not.toMatch(/\btruncate\b/i);
    expect(migrations).not.toMatch(/\bdelete\s+from\b/i);
  });
  it('presets are valid and the metric keys are unique', () => {
    for (const p of PRESETS) expect(validateInputs(p.inputs)).toEqual([]);
    expect(new Set(METRIC_DEFS.map((m) => m.key)).size).toBe(METRIC_DEFS.length);
  });
});

describe('comparison arithmetic', () => {
  it('reports absolute and percentage change, and refuses % against a zero baseline', () => {
    expect(delta(2, 3)).toEqual({ abs: 1, pct: 50 });
    expect(delta(-2, -1)).toEqual({ abs: 1, pct: 50 });
    expect(delta(0, 1)).toEqual({ abs: 1, pct: null });
    expect(delta(null, 1)).toEqual({ abs: null, pct: null });
  });
});
