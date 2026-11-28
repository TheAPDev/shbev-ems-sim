import { describe, expect, it } from 'vitest';
import { columnsToCsv, rowsToCsv, safeName } from '../src/lib/export';

describe('CSV export', () => {
  it('quotes fields per RFC 4180 and blanks non-finite numbers', () => {
    const csv = rowsToCsv(['a', 'b'], [['x,y', 'say "hi"'], [1.5, Number.NaN]], ['source: test']);
    expect(csv).toBe('# source: test\r\na,b\r\n"x,y","say ""hi"""\r\n1.5,\r\n');
  });
  it('converts column arrays (including typed arrays) to rows', () => {
    expect(columnsToCsv({ t: Float64Array.from([0, 1]), v: ['a', 'b'] })).toBe('t,v\r\n0,a\r\n1,b\r\n');
  });
  it('produces safe file names', () => {
    expect(safeName('Trip · pilot/3w: WLTC')).toBe('Trip_pilot_3w_WLTC');
  });
});
