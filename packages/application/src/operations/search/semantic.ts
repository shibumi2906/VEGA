import { canonicalJson, contentHash } from '@vega/domain';
export const searchTokens = (text: string) =>
  text
    .normalize('NFKC')
    .toLocaleLowerCase('und')
    .match(/[\p{L}\p{N}]{2,}/gu) ?? [];
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);
const unit = (a: number[]) => {
  const n = Math.sqrt(dot(a, a));
  return a.map((v) => (n > 1e-12 ? v / n : 0));
};
export interface SemanticModel {
  id: string;
  provider: string;
  embeddings: number[][];
  query(text: string): number[];
}
export interface SemanticProvider {
  readonly id: string;
  fit(texts: string[]): SemanticModel;
}
/** Local latent semantic analysis, trained only on the authorized corpus. No provider/network or fabricated responses. */
export class LocalLsa implements SemanticProvider {
  readonly id = 'vega-tfidf-lsa-1';
  fit(texts: string[]): SemanticModel {
    if (texts.length > 500 || texts.some((t) => t.length > 20000))
      throw new Error('SEARCH_SEMANTIC_LIMIT');
    const docs = texts.map(searchTokens),
      freq = new Map<string, number>();
    for (const terms of docs)
      for (const term of new Set(terms)) freq.set(term, (freq.get(term) ?? 0) + 1);
    const vocabulary = [...freq.keys()].sort().slice(0, 10000),
      idf = vocabulary.map((t) => Math.log(1 + texts.length / (freq.get(t) ?? 1))),
      indices = new Map(vocabulary.map((v, i) => [v, i]));
    const vector = (terms: string[]) => {
        const v = Array(vocabulary.length).fill(0) as number[];
        for (const t of terms) {
          const i = indices.get(t);
          if (i !== undefined) v[i]! += 1;
        }
        return unit(v.map((x, i) => Math.log(1 + x) * idf[i]!));
      },
      matrix = docs.map(vector),
      basis: number[][] = [];
    const multiply = (v: number[]) => {
      const out = Array(vocabulary.length).fill(0) as number[];
      for (const row of matrix) {
        const coefficient = dot(row, v);
        row.forEach((x, i) => {
          out[i]! += x * coefficient;
        });
      }
      return out;
    };
    const dimensions = Math.min(8, Math.max(1, Math.floor(texts.length / 2)), vocabulary.length);
    for (let k = 0; k < dimensions; k++) {
      let v = unit(vocabulary.map((_, i) => Math.sin((i + 1) * (k + 1) * 1.61803398875)));
      for (let step = 0; step < 40; step++) {
        const next = multiply(v);
        for (const prior of basis) {
          const amount = dot(next, prior);
          for (let i = 0; i < next.length; i++) next[i]! -= amount * prior[i]!;
        }
        v = unit(next);
      }
      if (dot(v, v) > 0.9) basis.push(v);
    }
    const embed = (v: number[]) => unit(basis.map((b) => dot(v, b))),
      embeddings = matrix.map(embed),
      id = contentHash(canonicalJson({ provider: this.id, texts, vocabulary, basis }));
    return {
      id,
      provider: this.id,
      embeddings,
      query: (text) => embed(vector(searchTokens(text))),
    };
  }
}
export const semanticScore = (a: number[], b: number[]) => dot(a, b);
