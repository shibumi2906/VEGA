import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState, useEffect } from 'react';
import { narrativeTemplate, type NarrativeGraph } from '@vega/domain/narrative';
import type { VariableDefinition, Effect } from '@vega/domain/narrative/conditions';
import { ConditionForm } from './ConditionForm';
import { ValueInput } from './ValueInput';
import { textRequest } from '../collaboration/TextWorkspace';
import { StudioExports } from '../jobs/StudioExports';
export function NarrativeEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/narratives`,
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [draft, setDraft] = useState<NarrativeGraph>(() =>
      narrativeTemplate(() => crypto.randomUUID()),
    ),
    [row, setRow] = useState<{
      id: string;
      document_id: string;
      version: number;
      canonical_hash: string;
      approved: boolean;
    } | null>(null),
    [selected, setSelected] = useState(''),
    [varName, setVarName] = useState(''),
    [issues, setIssues] = useState(''),
    [message, setMessage] = useState(''),
    [quote, setQuote] = useState(''),
    [brief, setBrief] = useState(''),
    [proposalId, setProposalId] = useState(''),
    [proposal, setProposal] = useState('');
  const [loading, setLoading] = useState(false);
  const [expectations, setExpectations] = useState('[]');
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    }
  }
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
  }
  async function open(id: string) {
    setLoading(true);
    try {
      const r = await textRequest(base + '/' + id, csrf);
      setRow(r);
      setDraft(r.document);
      setSelected(r.document.entry);
      setIssues(JSON.stringify(r.analysis, null, 2));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId, csrf]);
  function change(fn: (d: NarrativeGraph) => void) {
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  function definition(type: VariableDefinition['type']): VariableDefinition {
    return type === 'boolean'
      ? { type, initial: false }
      : type === 'integer'
        ? { type, min: 0, max: 10, initial: 0 }
        : type === 'enum'
          ? { type, values: ['one', 'two'], initial: 'one' }
          : { type, maxLength: 100, initial: '' };
  }
  const node = draft.nodes.find((n) => n.id === selected);
  const proposalView = proposal
    ? (JSON.parse(proposal) as { result: NarrativeGraph; source_id: string; decision: string })
    : null;
  return (
    <section className="vega-studio" aria-label={ui('ui.434e9f2a597d')}>
      <h2>{ui('ui.f53322c80caf')}</h2>
      <p>{ui('ui.aacebf197620')}</p>
      {row && (
        <fieldset>
          <legend>{ui('ui.b14322a3dbc6')}</legend>
          <label>
            {ui('ui.d48d6d1e5d7b')}
            <textarea
              aria-label={ui('ui.d9933d25a915')}
              value={expectations}
              onChange={(e) => setExpectations(e.target.value)}
            />
          </label>
          <p>{ui('ui.2bc24e947da9')}</p>
          <StudioExports
            base={base}
            sourceId={row.id}
            csrf={csrf}
            formats={['json', 'html', 'pdf']}
            input={() => ({ expectations: JSON.parse(expectations) })}
          />
        </fieldset>
      )}
      <fieldset disabled={loading} aria-busy={loading}>
        <legend>{ui('ui.a7b91c2ced23')}</legend>
        <button
          onClick={() => {
            setRow(null);
            const d = narrativeTemplate(() => crypto.randomUUID());
            setDraft(d);
            setSelected(d.entry);
          }}
        >
          {ui('ui.3346ffbb272f')}
        </button>
        <select
          aria-label={ui('ui.0d5e2509b6f5')}
          value={row?.id ?? ''}
          onChange={(e) => void run(() => open(e.target.value))}
        >
          <option value="">{ui('ui.ea1f40824607')}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title}
              {ui('ui.e40f814f7ee9')}
              {i.version}
            </option>
          ))}
        </select>
        <p>{row?.approved ? 'Approved revision' : 'Working draft'}</p>
        <label>
          {ui('ui.1c4af02aff17')}
          <input
            aria-label={ui('ui.7e2103928564')}
            value={draft.title}
            onChange={(e) =>
              change((d) => {
                d.title = e.target.value;
              })
            }
          />
        </label>
        <div
          aria-label={ui('ui.e9ae4cbc2ca4')}
          style={{ position: 'relative', height: 350, overflow: 'auto', border: '1px solid #999' }}
        >
          <svg
            width={Math.max(900, ...draft.nodes.map((n) => n.x + 200))}
            height={Math.max(350, ...draft.nodes.map((n) => n.y + 80))}
            aria-hidden="true"
            style={{ position: 'absolute', inset: 0 }}
          >
            {draft.edges.map((e) => {
              const a = draft.nodes.find((n) => n.id === e.from),
                b = draft.nodes.find((n) => n.id === e.to);
              return a && b ? (
                <g key={e.id}>
                  <line x1={a.x + 70} y1={a.y + 20} x2={b.x + 70} y2={b.y + 20} stroke="#777" />
                  <text x={(a.x + b.x) / 2 + 70} y={(a.y + b.y) / 2 + 10}>
                    {e.label}
                  </text>
                </g>
              ) : null;
            })}
          </svg>
          {draft.nodes.map((n) => (
            <button
              key={n.id}
              aria-label={'Graph node ' + n.title}
              aria-pressed={selected === n.id}
              style={{
                position: 'absolute',
                left: n.x,
                top: n.y,
                width: 140,
                border: n.ending ? '3px double #286b45' : '1px solid #777',
              }}
              onClick={() => setSelected(n.id)}
            >
              {n.title}
              {n.ending ? ' (ending)' : ''}
            </button>
          ))}
        </div>
        <button
          onClick={() =>
            change((d) => {
              const id = crypto.randomUUID();
              d.nodes.push({ id, title: 'New node', text: '', ending: false, x: 20, y: 180 });
              setSelected(id);
            })
          }
        >
          {ui('ui.e5790c38ecc7')}
        </button>
        <label>
          {ui('ui.6290a682b4a1')}
          <select
            aria-label={ui('ui.6290a682b4a1')}
            value={draft.entry}
            onChange={(e) =>
              change((d) => {
                d.entry = e.target.value;
              })
            }
          >
            {draft.nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
        <table>
          <caption>{ui('ui.6e82bd47cb84')}</caption>
          <thead>
            <tr>
              <th>{ui('ui.e77a383ee52d')}</th>
              <th>{ui('ui.3091aca226ef')}</th>
              <th>{ui('ui.2c20a47f2805')}</th>
              <th>{ui('ui.2b8ce01d26a1')}</th>
              <th>{ui('ui.6b53aafe28bd')}</th>
            </tr>
          </thead>
          <tbody>
            {draft.nodes.map((n, i) => (
              <tr key={n.id}>
                <td>
                  <input
                    aria-label={`Node ${i + 1} title`}
                    value={n.title}
                    onChange={(e) =>
                      change((d) => {
                        d.nodes[i]!.title = e.target.value;
                      })
                    }
                  />
                </td>
                <td>
                  <textarea
                    aria-label={`Node ${i + 1} text`}
                    value={n.text}
                    onChange={(e) =>
                      change((d) => {
                        d.nodes[i]!.text = e.target.value;
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    aria-label={`Node ${i + 1} ending`}
                    type="checkbox"
                    checked={n.ending}
                    onChange={(e) =>
                      change((d) => {
                        d.nodes[i]!.ending = e.target.checked;
                      })
                    }
                  />
                </td>
                <td>
                  {(['x', 'y'] as const).map((k) => (
                    <input
                      key={k}
                      aria-label={`Node ${i + 1} ${k}`}
                      type="number"
                      value={n[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.nodes[i]![k] = Number(e.target.value);
                        })
                      }
                    />
                  ))}
                </td>
                <td>
                  <button
                    onClick={() => {
                      setSelected(n.id);
                    }}
                  >
                    {ui('ui.266aa57e010c')}
                    {i + 1}
                  </button>
                  <button
                    onClick={() =>
                      change((d) => {
                        d.nodes.splice(i, 1);
                        d.edges = d.edges.filter((e) => e.from !== n.id && e.to !== n.id);
                      })
                    }
                  >
                    {ui('ui.984cb4388a89')}
                    {i + 1}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <fieldset>
          <legend>{ui('ui.340e3b880423')}</legend>
          <label>
            {ui('ui.fa73c0772ca2')}
            <input value={varName} onChange={(e) => setVarName(e.target.value)} />
          </label>
          <button
            onClick={() => {
              if (
                !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(varName) ||
                ['constructor', 'prototype', '__proto__'].includes(varName)
              ) {
                setMessage(ui('ui.6886185fac0e'));
                return;
              }
              change((d) => {
                d.variables[varName] = definition('boolean');
              });
            }}
          >
            {ui('ui.1cff6d2fc95f')}
          </button>
          {Object.entries(draft.variables).map(([key, def]) => (
            <fieldset key={key}>
              <legend>{key}</legend>
              <select
                aria-label={'Variable ' + key + ' type'}
                value={def.type}
                onChange={(e) =>
                  change((d) => {
                    d.variables[key] = definition(e.target.value as VariableDefinition['type']);
                  })
                }
              >
                {['boolean', 'integer', 'enum', 'string'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label>
                {ui('ui.1f397413e439')}
                <ValueInput
                  label={'Variable ' + key + ' initial'}
                  type={def.type}
                  value={def.initial}
                  onChange={(v) =>
                    change((d) => {
                      d.variables[key] = { ...def, initial: v } as VariableDefinition;
                    })
                  }
                />
              </label>
              {def.type === 'integer' &&
                (['min', 'max'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      type="number"
                      value={def[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.variables[key] = { ...def, [k]: Number(e.target.value) };
                        })
                      }
                    />
                  </label>
                ))}
              {def.type === 'enum' && (
                <label>
                  {ui('ui.53b09e104f60')}
                  <input
                    value={def.values.join(',')}
                    onChange={(e) =>
                      change((d) => {
                        d.variables[key] = { ...def, values: e.target.value.split(',') };
                      })
                    }
                  />
                </label>
              )}
              {def.type === 'string' && (
                <label>
                  {ui('ui.ac1dbf51b18d')}
                  <input
                    type="number"
                    value={def.maxLength}
                    onChange={(e) =>
                      change((d) => {
                        d.variables[key] = { ...def, maxLength: Number(e.target.value) };
                      })
                    }
                  />
                </label>
              )}
              <button
                onClick={() =>
                  change((d) => {
                    delete d.variables[key];
                  })
                }
              >
                {ui('ui.3afa8b279e07')}
                {key}
              </button>
            </fieldset>
          ))}
        </fieldset>
        <button
          onClick={() =>
            change((d) => {
              d.edges.push({
                id: crypto.randomUUID(),
                from: selected || d.entry,
                to: d.nodes.find((n) => n.id !== selected)?.id ?? d.entry,
                label: 'Choice',
                condition: { kind: 'literal', value: true },
                effects: [],
              });
            })
          }
        >
          {ui('ui.2ca4183524fb')}
        </button>
        {draft.edges.map((e, i) => (
          <fieldset key={e.id}>
            <legend>
              {ui('ui.bb767c3b04d7')}
              {i + 1}
            </legend>
            {(['from', 'to'] as const).map((k) => (
              <label key={k}>
                {k}
                <select
                  aria-label={`Edge ${i + 1} ${k}`}
                  value={e[k]}
                  onChange={(v) =>
                    change((d) => {
                      d.edges[i]![k] = v.target.value;
                    })
                  }
                >
                  {draft.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <input
              aria-label={`Edge ${i + 1} label`}
              value={e.label}
              onChange={(v) =>
                change((d) => {
                  d.edges[i]!.label = v.target.value;
                })
              }
            />
            <ConditionForm
              value={e.condition}
              variables={draft.variables}
              path={'Edge ' + (i + 1) + ' condition'}
              onChange={(c) =>
                change((d) => {
                  d.edges[i]!.condition = c;
                })
              }
            />
            {e.effects.map((effect, j) => (
              <fieldset key={j}>
                <legend>
                  {ui('ui.9a4d1c56f221')}
                  {j + 1}
                </legend>
                <select
                  aria-label={`Effect ${i + 1}.${j + 1} kind`}
                  value={effect.kind}
                  onChange={(v) =>
                    change((d) => {
                      d.edges[i]!.effects[j] =
                        v.target.value === 'set'
                          ? { kind: 'set', variable: effect.variable, value: 0 }
                          : {
                              kind: v.target.value as 'increment' | 'decrement',
                              variable: effect.variable,
                              amount: 1,
                            };
                    })
                  }
                >
                  {['set', 'increment', 'decrement'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <select
                  aria-label={`Effect ${i + 1}.${j + 1} variable`}
                  value={effect.variable}
                  onChange={(v) =>
                    change((d) => {
                      d.edges[i]!.effects[j] = { ...effect, variable: v.target.value };
                    })
                  }
                >
                  {Object.keys(draft.variables).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <ValueInput
                  label={`Effect ${i + 1}.${j + 1} value`}
                  type={
                    effect.kind === 'set'
                      ? (draft.variables[effect.variable]?.type ?? 'string')
                      : 'integer'
                  }
                  value={effect.kind === 'set' ? effect.value : effect.amount}
                  onChange={(v) =>
                    change((d) => {
                      d.edges[i]!.effects[j] =
                        effect.kind === 'set'
                          ? { ...effect, value: v }
                          : { ...effect, amount: Number(v) };
                    })
                  }
                />
                <button
                  onClick={() =>
                    change((d) => {
                      d.edges[i]!.effects.splice(j, 1);
                    })
                  }
                >
                  {ui('ui.7b70b8546c85')}
                </button>
              </fieldset>
            ))}
            <button
              onClick={() =>
                change((d) => {
                  const key = Object.keys(d.variables)[0] ?? '';
                  const value = d.variables[key]?.initial ?? true;
                  const effect: Effect = { kind: 'set', variable: key, value };
                  d.edges[i]!.effects.push(effect);
                })
              }
            >
              {ui('ui.fdb21227e6c3')}
            </button>
            <button
              onClick={() =>
                change((d) => {
                  d.edges.splice(i, 1);
                })
              }
            >
              {ui('ui.9e952708be54')}
              {i + 1}
            </button>
          </fieldset>
        ))}
        <label>
          {ui('ui.76294c081bca')}
          <select
            value={draft.cyclePolicy}
            onChange={(e) =>
              change((d) => {
                d.cyclePolicy = e.target.value as 'forbid' | 'bounded';
              })
            }
          >
            <option value="forbid">{ui('ui.76626ec9e79c')}</option>
            <option value="bounded">{ui('ui.73060ad79f2c')}</option>
          </select>
        </label>
        {(['maxStates', 'maxTransitions', 'maxDepth'] as const).map((k) => (
          <label key={k}>
            {k}
            <input
              type="number"
              value={draft.analysis[k]}
              onChange={(e) =>
                change((d) => {
                  d.analysis[k] = Number(e.target.value);
                })
              }
            />
          </label>
        ))}
        <button
          onClick={() =>
            void run(async () =>
              setIssues(
                JSON.stringify(
                  await textRequest(base + '/validate', csrf, { document: draft }),
                  null,
                  2,
                ),
              ),
            )
          }
        >
          {ui('ui.0a4e96aee1ea')}
        </button>
        <pre aria-label={ui('ui.7e5039103f70')}>{issues}</pre>
        <button
          onClick={() =>
            void run(async () => {
              const s = await textRequest(base, csrf, {
                document: draft,
                expectedVersion: row?.version ?? 0,
                ...(row ? { documentId: row.document_id } : {}),
              });
              await refresh();
              await open(s.id);
              setMessage(ui('ui.db1396e95195') + s.version);
            })
          }
        >
          {ui('ui.659711cfd544')}
        </button>
        {row && (
          <>
            <button
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/' + row.id + '/approve', csrf, {
                    hash: row.canonical_hash,
                  });
                  await open(row.id);
                  setMessage(ui('ui.7a51ee60e795'));
                })
              }
            >
              {ui('ui.585698d098be')}
            </button>
            <fieldset>
              <legend>{ui('ui.f9d9a386a988')}</legend>
              <label>
                {ui('ui.ed4285f9429b')}
                <input value={brief} onChange={(e) => setBrief(e.target.value)} />
              </label>
              <label>
                {ui('ui.799085a77f2f')}
                <input value={quote} onChange={(e) => setQuote(e.target.value)} />
              </label>
              <button
                disabled={!node || node.ending}
                onClick={() =>
                  void run(async () => {
                    const p = await textRequest(base + '/proposals', csrf, {
                      sourceId: row.id,
                      nodeId: selected,
                      brief,
                      quoteId: quote,
                    });
                    setProposalId(p.id);
                    setProposal(
                      JSON.stringify(await textRequest(base + '/proposals/' + p.id, csrf), null, 2),
                    );
                    setMessage(ui('ui.51ca02fc1a0c'));
                  })
                }
              >
                {ui('ui.e46268dea774')}
              </button>
              <label>
                {ui('ui.15597ff19e53')}
                <input value={proposalId} onChange={(e) => setProposalId(e.target.value)} />
              </label>
              <button
                onClick={() =>
                  void run(async () =>
                    setProposal(
                      JSON.stringify(
                        await textRequest(base + '/proposals/' + proposalId, csrf),
                        null,
                        2,
                      ),
                    ),
                  )
                }
              >
                {ui('ui.bc1edec4402e')}
              </button>
              {proposalView && (
                <div aria-label={ui('ui.3679a51309fd')}>
                  <p>
                    {proposalView.decision}
                    {ui('ui.936284edf63a')}
                    {proposalView.source_id}
                  </p>
                  {proposalView.result.nodes
                    .filter((n) => !draft.nodes.some((x) => x.id === n.id))
                    .map((n) => (
                      <article key={n.id}>
                        <h3>{n.title}</h3>
                        <p>{n.text}</p>
                      </article>
                    ))}
                  <details>
                    <summary>{ui('ui.ffd13346cdb0')}</summary>
                    <pre aria-label={ui('ui.6c4f5238cd8a')}>
                      {JSON.stringify(proposalView.result, null, 2)}
                    </pre>
                  </details>
                </div>
              )}
              <button
                onClick={() =>
                  void run(async () => {
                    const s = await textRequest(
                      base + '/proposals/' + proposalId + '/accept',
                      csrf,
                      {
                        expectedVersion: row.version,
                      },
                    );
                    await refresh();
                    await open(s.id);
                    setMessage(ui('ui.1c7d9af54d77'));
                  })
                }
              >
                {ui('ui.98b7e96511ac')}
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/proposals/' + proposalId + '/reject', csrf, {});
                    setMessage(ui('ui.ad35cb885cad'));
                  })
                }
              >
                {ui('ui.6ff5373d0297')}
              </button>
            </fieldset>
          </>
        )}
      </fieldset>
      <p role="status" aria-label={ui('ui.89fb4d8bcdce')}>
        {message}
      </p>
      {row && draft && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'narrative', id: row.id }}
          currentDocument={draft}
          onSaved={async (ref) => {
            await open(ref.id);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
