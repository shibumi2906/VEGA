import { useState, useEffect } from 'react';
import { narrativeTemplate, type NarrativeGraph } from '@vega/domain/narrative';
import type { VariableDefinition, Effect } from '@vega/domain/narrative/conditions';
import { ConditionForm } from './ConditionForm';
import { ValueInput } from './ValueInput';
import { textRequest } from '../collaboration/TextWorkspace';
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
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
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
    <section className="vega-studio" aria-label="Редактор веток">
      <h2>Ветвящийся игровой сценарий</h2>
      <p>Редактор документа и предложений; игровой runtime не запускается.</p>
      <fieldset disabled={loading} aria-busy={loading}>
        <legend>Граф и предложения</legend>
        <button
          onClick={() => {
            setRow(null);
            const d = narrativeTemplate(() => crypto.randomUUID());
            setDraft(d);
            setSelected(d.entry);
          }}
        >
          Новый граф
        </button>
        <select
          aria-label="Narrative revision"
          value={row?.id ?? ''}
          onChange={(e) => void run(() => open(e.target.value))}
        >
          <option value="">Открыть</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title} v{i.version}
            </option>
          ))}
        </select>
        <p>{row?.approved ? 'Approved revision' : 'Working draft'}</p>
        <label>
          Название графа
          <input
            aria-label="Narrative title"
            value={draft.title}
            onChange={(e) =>
              change((d) => {
                d.title = e.target.value;
              })
            }
          />
        </label>
        <div
          aria-label="Graph canvas"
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
          Добавить узел
        </button>
        <label>
          Entry node
          <select
            aria-label="Entry node"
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
          <caption>Доступная таблица узлов</caption>
          <thead>
            <tr>
              <th>Узел</th>
              <th>Текст</th>
              <th>Концовка</th>
              <th>Позиция X/Y</th>
              <th>Действие</th>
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
                    Выбрать {i + 1}
                  </button>
                  <button
                    onClick={() =>
                      change((d) => {
                        d.nodes.splice(i, 1);
                        d.edges = d.edges.filter((e) => e.from !== n.id && e.to !== n.id);
                      })
                    }
                  >
                    Удалить узел {i + 1}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <fieldset>
          <legend>Переменные</legend>
          <label>
            New variable name
            <input value={varName} onChange={(e) => setVarName(e.target.value)} />
          </label>
          <button
            onClick={() => {
              if (
                !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(varName) ||
                ['constructor', 'prototype', '__proto__'].includes(varName)
              ) {
                setMessage('Invalid variable name');
                return;
              }
              change((d) => {
                d.variables[varName] = definition('boolean');
              });
            }}
          >
            Добавить переменную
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
                Initial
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
                  Values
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
                  maxLength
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
                Удалить variable {key}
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
          Добавить ребро
        </button>
        {draft.edges.map((e, i) => (
          <fieldset key={e.id}>
            <legend>Ребро {i + 1}</legend>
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
                <legend>Эффект {j + 1}</legend>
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
                  Удалить эффект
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
              Добавить эффект
            </button>
            <button
              onClick={() =>
                change((d) => {
                  d.edges.splice(i, 1);
                })
              }
            >
              Удалить ребро {i + 1}
            </button>
          </fieldset>
        ))}
        <label>
          Cycle policy
          <select
            value={draft.cyclePolicy}
            onChange={(e) =>
              change((d) => {
                d.cyclePolicy = e.target.value as 'forbid' | 'bounded';
              })
            }
          >
            <option>forbid</option>
            <option>bounded</option>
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
          Проверить граф
        </button>
        <pre aria-label="Narrative issues">{issues}</pre>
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
              setMessage('Narrative saved v' + s.version);
            })
          }
        >
          Сохранить граф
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
                  setMessage('Graph approved');
                })
              }
            >
              Утвердить граф
            </button>
            <fieldset>
              <legend>Local deterministic Fake proposal</legend>
              <label>
                Branch brief
                <input value={brief} onChange={(e) => setBrief(e.target.value)} />
              </label>
              <label>
                Narrative quote ID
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
                    setMessage('Fake proposal created');
                  })
                }
              >
                Предложить ветку
              </button>
              <label>
                Narrative proposal ID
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
                Открыть proposal
              </button>
              {proposalView && (
                <div aria-label="Branch proposal review">
                  <p>
                    {proposalView.decision} / source {proposalView.source_id}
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
                    <summary>Полный предложенный граф</summary>
                    <pre aria-label="Narrative proposal">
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
                    setMessage('Proposal accepted into working revision');
                  })
                }
              >
                Принять ветку
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/proposals/' + proposalId + '/reject', csrf, {});
                    setMessage('Proposal rejected');
                  })
                }
              >
                Отклонить ветку
              </button>
            </fieldset>
          </>
        )}
      </fieldset>
      <p role="status">{message}</p>
    </section>
  );
}
