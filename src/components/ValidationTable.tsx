import type { ValidationReport } from '../model/validation';
import { fmt } from '../lib/format';
import { Panel, ValidationBadge } from './common';

export function ValidationTable({ report }: { report: ValidationReport | null }) {
  if (!report) return null;
  return (
    <Panel title="Model validation checks" aside={<ValidationBadge status={report.status} />}>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Check</th><th>Result</th><th>Discrepancy</th><th>Tolerance</th><th style={{ textAlign: 'left' }}>What it tests</th></tr></thead>
          <tbody>{report.checks.map((c) => (
            <tr key={c.key}>
              <td>{c.label}{c.severity === 'advisory' && <div className="sub">advisory</div>}</td>
              <td className={c.pass ? 'better' : c.severity === 'hard' ? 'worse' : ''} style={!c.pass && c.severity === 'advisory' ? { color: 'var(--warn)' } : undefined}>
                {c.pass ? 'pass' : c.severity === 'hard' ? 'fail' : 'flagged'}
              </td>
              <td>{Math.abs(c.value) < 1e-3 && c.value !== 0 ? c.value.toExponential(2) : fmt(c.value, 4)} <span className="sub">{c.unit}</span></td>
              <td>{c.tolerance === 0 ? '0' : c.tolerance < 1e-3 ? c.tolerance.toExponential(0) : fmt(c.tolerance, 3)} <span className="sub">{c.unit}</span></td>
              <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{c.detail}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="note">
        These are internal-consistency and physical-bound checks of this run's outputs (verification). They do not compare the model with measurements
        from a physical vehicle; no such measurements are available for this system.
      </p>
    </Panel>
  );
}
