import type { ValidationReport } from '../../../src/types.js';
import type { RangeView } from '../../../src/derive.js';
import { Card, Tile } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { int, pct, usd } from '../format.js';

export function Validation({ data }: { data: RangeView }): JSX.Element {
  const v = data.validation;

  if (v === null) {
    return (
      <Card title="Validation" sub="Lancer npm run validate pour produire le rapport de calibration.">
        <p className="empty">Aucun rapport dans usage.json.</p>
      </Card>
    );
  }

  const worstColumns: Column<ValidationReport['worst'][number]>[] = [
    {
      key: 'sessionId',
      label: 'Session',
      value: (w) => w.sessionId,
      render: (w) => <span className="trunc">{w.sessionId}</span>,
    },
    { key: 'oracle', label: 'Oracle', align: 'right', value: (w) => w.oracle, render: (w) => usd(w.oracle) },
    { key: 'computed', label: 'Calcul', align: 'right', value: (w) => w.computed, render: (w) => usd(w.computed) },
    {
      key: 'deltaPct',
      label: 'Écart',
      align: 'right',
      // Trier sur la valeur absolue : c'est l'ampleur de l'écart qui compte,
      // pas son sens.
      value: (w) => Math.abs(w.deltaPct),
      render: (w) => pct(w.deltaPct),
    },
  ];

  const exactOk = v.exact.records > 0 && Math.abs(v.exact.deltaPct) < 0.01;
  const scanOk = Math.abs(v.scan.deltaPct) < 20;

  return (
    <>
      <div className="tiles">
        <Tile
          label="Reproduction exacte"
          value={exactOk ? '✓ conforme' : '✗ écart'}
          note={`${int(v.exact.records)} enregistrements à ${pct(Math.abs(v.exact.deltaPct), 4)}`}
        />
        <Tile
          label="Périmètre Cowork"
          value={pct(v.scan.deltaPct)}
          note={`oracle ${usd(v.scan.oracle)} / calcul ${usd(v.scan.computed)}`}
        />
        <Tile label="Lignes dédoublonnées" value={int(data.issues.duplicateLines)} note="occurrences écartées" />
        <Tile label="Lignes illisibles" value={int(data.issues.unparsableLines)} />
      </div>

      <Card
        title="Calibration contre l’oracle du SDK"
        sub="Cowork publie le coût que le SDK s’attribue. C’est la seule référence externe disponible : Claude Code n’en fournit aucune."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mesure</th>
                <th className="num">Enregistrements</th>
                <th className="num">Oracle</th>
                <th className="num">Calcul</th>
                <th className="num">Écart</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Écritures en TTL 5 min seul</td>
                <td className="num">{int(v.exact.records)}</td>
                <td className="num">{usd(v.exact.oracle)}</td>
                <td className="num">{usd(v.exact.computed)}</td>
                <td className={`num ${exactOk ? 'good' : 'warn'}`}>{pct(v.exact.deltaPct, 4)}</td>
              </tr>
              <tr>
                <td>Tous les enregistrements</td>
                <td className="num">{int(v.overall.records)}</td>
                <td className="num">{usd(v.overall.oracle)}</td>
                <td className="num">{usd(v.overall.computed)}</td>
                <td className="num">{pct(v.overall.deltaPct)}</td>
              </tr>
              <tr>
                <td>Périmètre Cowork complet</td>
                <td className="num">—</td>
                <td className="num">{usd(v.scan.oracle)}</td>
                <td className="num">{usd(v.scan.computed)}</td>
                <td className={`num ${scanOk ? '' : 'warn'}`}>{pct(v.scan.deltaPct)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="sub" style={{ marginTop: 14, marginBottom: 0 }}>
          La première ligne prouve la table tarifaire : en supposant toutes les écritures
          en TTL 5 min, on reproduit le coût du SDK au dix-millième de pourcent. La deuxième
          s’en écarte parce que <code>modelUsage</code> n’expose pas la ventilation du TTL —
          les écritures en TTL 1 h y sont invisibles alors qu’elles coûtent 2×. La troisième
          compare le calcul par message, lui conscient du TTL, au total de l’oracle : l’écart
          négatif restant correspond aux requêtes facturées que les transcripts ne
          journalisent pas.
        </p>
      </Card>

      {v.worst.length > 0 && (
        <Card title="Sessions les plus écartées" sub="Là où le calcul par message diverge le plus de l’oracle.">
          <DataTable
            rows={v.worst}
            columns={worstColumns}
            rowKey={(w) => w.sessionId}
            initialSort={{ key: 'deltaPct', direction: 'desc' }}
            minRowsForControls={99}
          />
        </Card>
      )}
    </>
  );
}
