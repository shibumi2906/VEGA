import { ui } from '@vega/i18n';
import { relationRows, type RelationRow } from '@vega/ui';
export function Relations({ rows, filter }: { rows: RelationRow[]; filter: string }) {
  const edges = relationRows(rows, filter);
  return (
    <>
      <svg
        role="img"
        aria-label={ui('ui.b2fa53437071')}
        viewBox={'0 0 600 ' + Math.max(80, edges.length * 60)}
        data-edge-count={edges.length}
      >
        {edges.map((e, i) => (
          <g key={e.id}>
            <line x1="110" y1={i * 60 + 30} x2="480" y2={i * 60 + 30} stroke="currentColor" />
            <circle cx="100" cy={i * 60 + 30} r="8" />
            <circle cx="490" cy={i * 60 + 30} r="8" />
            <text x="5" y={i * 60 + 20}>
              {e.subject_label}
            </text>
            <text x="230" y={i * 60 + 20}>
              {e.predicate}
            </text>
            <text x="450" y={i * 60 + 20}>
              {e.object_label}
            </text>
          </g>
        ))}
      </svg>
      <table aria-label={ui('ui.35acd875a806')} data-edge-count={edges.length}>
        <thead>
          <tr>
            <th>{ui('ui.c866b2c67e8e')}</th>
            <th>{ui('ui.b17160b3d310')}</th>
            <th>{ui('ui.cedecb919c3a')}</th>
          </tr>
        </thead>
        <tbody>
          {edges.map((e) => (
            <tr key={e.id}>
              <td>{e.subject_label}</td>
              <td>{e.predicate}</td>
              <td>{e.object_label}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
