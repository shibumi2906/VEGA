import { canonicalJson, contentHash } from '../works/index.js';
import { analyzeNarrative, type NarrativeGraph } from './graph.js';
import {
  initialNarrativeState,
  evaluateCondition,
  applyEffects,
  validateNarrativeState,
  type NarrativeState,
} from './conditions.js';
export interface NarrativeExpectation {
  label: string;
  edges: string[];
  ending: string;
  state: NarrativeState;
}
export interface NarrativePackage {
  schemaVersion: 1;
  manifest: {
    schemaId: 'urn:vega:narrative:package:1';
    semanticVersion: '1';
    sourceRevisionId: string;
    sourceHash: string;
    documentHash: string;
    expectationsHash: string;
  };
  document: NarrativeGraph;
  expectations: NarrativeExpectation[];
}
function exact(v: object, keys: string[]) {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    Object.keys(v).sort().join('|') !== [...keys].sort().join('|')
  )
    throw new Error('NARRATIVE_PACKAGE_SCHEMA');
}
export function verifyNarrativePackage(p: NarrativePackage) {
  exact(p, ['schemaVersion', 'manifest', 'document', 'expectations']);
  exact(p.document, [
    'schemaVersion',
    'title',
    'variables',
    'entry',
    'nodes',
    'edges',
    'cyclePolicy',
    'analysis',
  ]);
  exact(p.document.analysis, ['maxStates', 'maxTransitions', 'maxDepth']);
  if (!Array.isArray(p.document.nodes) || !Array.isArray(p.document.edges))
    throw new Error('NARRATIVE_PACKAGE_SCHEMA');
  for (const node of p.document.nodes) exact(node, ['id', 'title', 'text', 'ending', 'x', 'y']);
  for (const edge of p.document.edges)
    exact(edge, ['id', 'from', 'to', 'label', 'condition', 'effects']);
  exact(p.manifest, [
    'schemaId',
    'semanticVersion',
    'sourceRevisionId',
    'sourceHash',
    'documentHash',
    'expectationsHash',
  ]);
  if (
    p.schemaVersion !== 1 ||
    p.manifest.schemaId !== 'urn:vega:narrative:package:1' ||
    p.manifest.semanticVersion !== '1' ||
    !/^[a-f0-9-]{36}$/i.test(p.manifest.sourceRevisionId) ||
    [p.manifest.sourceHash, p.manifest.documentHash, p.manifest.expectationsHash].some(
      (h) => !/^[a-f0-9]{64}$/.test(h),
    )
  )
    throw new Error('NARRATIVE_PACKAGE_VERSION');
  if (
    contentHash(canonicalJson(p.document)) !== p.manifest.documentHash ||
    p.manifest.sourceHash !== p.manifest.documentHash ||
    contentHash(canonicalJson(p.expectations)) !== p.manifest.expectationsHash
  )
    throw new Error('NARRATIVE_PACKAGE_HASH');
  const analysis = analyzeNarrative(p.document);
  if (analysis.analysis_incomplete || analysis.issues.some((i) => i.severity === 'error'))
    throw new Error('NARRATIVE_PACKAGE_SEMANTICS');
  if (!Array.isArray(p.expectations) || !p.expectations.length || p.expectations.length > 100)
    throw new Error('NARRATIVE_EXPECTATIONS_REQUIRED');
  const labels = new Set<string>();
  const results = p.expectations.map((test) => {
    exact(test, ['label', 'edges', 'ending', 'state']);
    if (
      typeof test.label !== 'string' ||
      !test.label.trim() ||
      test.label.length > 200 ||
      labels.has(test.label) ||
      !Array.isArray(test.edges) ||
      test.edges.length > 1000
    )
      throw new Error('NARRATIVE_EXPECTATION_SCHEMA');
    labels.add(test.label);
    validateNarrativeState(p.document.variables, test.state);
    let node = p.document.entry,
      state = initialNarrativeState(p.document.variables);
    for (const id of test.edges) {
      const edge = p.document.edges.find((e) => e.id === id);
      if (
        !edge ||
        edge.from !== node ||
        p.document.nodes.find((n) => n.id === node)?.ending ||
        !evaluateCondition(p.document.variables, state, edge.condition)
      )
        throw new Error('NARRATIVE_EXPECTATION_PATH');
      state = applyEffects(p.document.variables, state, edge.effects);
      node = edge.to;
    }
    if (
      node !== test.ending ||
      !p.document.nodes.some((n) => n.id === node && n.ending) ||
      canonicalJson(state) !== canonicalJson(test.state)
    )
      throw new Error('NARRATIVE_EXPECTATION_STATE');
    return { label: test.label, ending: node, state };
  });
  return { schemaVersion: 1, manifest: p.manifest, analysis, paths: results };
}
export function narrativePackage(
  document: NarrativeGraph,
  sourceRevisionId: string,
  sourceHash: string,
  expectations: NarrativeExpectation[],
): NarrativePackage {
  const p: NarrativePackage = {
    schemaVersion: 1,
    manifest: {
      schemaId: 'urn:vega:narrative:package:1',
      semanticVersion: '1',
      sourceRevisionId,
      sourceHash,
      documentHash: contentHash(canonicalJson(document)),
      expectationsHash: contentHash(canonicalJson(expectations)),
    },
    document: structuredClone(document),
    expectations: structuredClone(expectations),
  };
  verifyNarrativePackage(p);
  return p;
}
export function narrativePackageHtml(p: NarrativePackage) {
  verifyNarrativePackage(p);
  const esc = (s: unknown) =>
    String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  const json = (v: unknown) => esc(JSON.stringify(v, null, 2));
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
    esc(p.document.title) +
    '</title><style>@page{size:A4;margin:18mm}body{font:11pt StudioMono,StudioArabic;line-height:1.6;overflow-wrap:anywhere}pre{white-space:pre-wrap;font:9pt monospace}section{break-inside:avoid}h2{break-after:avoid}</style><h1>' +
    esc(p.document.title) +
    '</h1><p>Schema 1 / semantics 1 / source ' +
    esc(p.manifest.sourceRevisionId) +
    '</p><h2>Variables</h2><pre>' +
    json(p.document.variables) +
    '</pre>' +
    p.document.nodes
      .map(
        (n) =>
          '<section><h2>' +
          esc(n.title) +
          (n.ending ? ' — ending' : '') +
          '</h2><p>' +
          esc(n.text) +
          '</p><small>' +
          esc(n.id) +
          (n.id === p.document.entry ? ' / entry' : '') +
          '</small>' +
          p.document.edges
            .filter((e) => e.from === n.id)
            .map(
              (e) =>
                '<p>' +
                esc(e.label) +
                ' → ' +
                esc(p.document.nodes.find((n) => n.id === e.to)?.title) +
                '</p><pre>' +
                json({ condition: e.condition, effects: e.effects }) +
                '</pre>',
            )
            .join('') +
          '</section>',
      )
      .join('') +
    '<h2>Golden paths</h2><pre>' +
    json(p.expectations) +
    '</pre></html>'
  );
}
