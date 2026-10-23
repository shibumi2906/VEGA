import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState } from 'react';
import {
  textBase,
  textRequest,
  type TextScope,
  type OpenDocument,
} from '../../collaboration/TextWorkspace';
export function ToolsPanel({
  scope,
  document,
  csrf,
}: {
  scope: TextScope;
  document: OpenDocument;
  csrf: string;
}) {
  const [query, setQuery] = useState(''),
    [replacement, setReplacement] = useState(''),
    [blockType, setBlockType] = useState(''),
    [preview, setPreview] = useState<{
      matches: number;
      blocks: number;
      hash: string;
      sequence: number;
      items: { nodeId: string; before: string; after: string }[];
    } | null>(null),
    [report, setReport] = useState<unknown>(null),
    [error, setError] = useState('');
  const path = textBase(scope),
    input = {
      documentId: document.id,
      epoch: document.epoch,
      query,
      replacement,
      ...(blockType ? { blockType } : {}),
    },
    run = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        setError('');
      } catch (e) {
        setError(operatorError(e));
      }
    };
  return (
    <section aria-label={ui('ui.947ebc5df8e4')}>
      <h4>{ui('ui.db9e7030a0b0')}</h4>
      <label>
        {ui('ui.be6156b8e4de')}
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      <label>
        {ui('ui.6e4964d15bac')}
        <input
          value={replacement}
          onChange={(e) => {
            setReplacement(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      <label>
        {ui('ui.401ef5c6f15e')}
        <input
          value={blockType}
          onChange={(e) => {
            setBlockType(e.target.value);
            setPreview(null);
          }}
          placeholder={ui('ui.cfefdf33e105')}
        />
      </label>
      <button
        onClick={() =>
          void run(async () =>
            setPreview(await textRequest(path + '/replace-preview', csrf, input)),
          )
        }
      >
        {ui('ui.c68af2408852')}
      </button>
      {preview && (
        <>
          <p>
            {preview.matches}
            {ui('ui.4b7dc7157820')}
            {preview.blocks}
            {ui('ui.e9f07631b522')}
          </p>
          <ul>
            {preview.items.map((i) => (
              <li key={i.nodeId}>
                <del>{i.before}</del>
                <ins>{i.after}</ins>
              </li>
            ))}
          </ul>
          <button
            onClick={() =>
              void run(async () => {
                await textRequest(path + '/replace', csrf, {
                  ...input,
                  sequence: preview.sequence,
                  previewHash: preview.hash,
                });
                setPreview(null);
              })
            }
          >
            {ui('ui.882b42fc7fb7')}
          </button>
        </>
      )}
      <button
        onClick={() =>
          void run(async () => {
            const head = await textRequest(path + '/head', csrf);
            setReport(await textRequest(path + '/screenplay-report?revisionId=' + head.head, csrf));
          })
        }
      >
        {ui('ui.eee00ded4cc6')}
      </button>
      {report !== null && (
        <pre aria-label={ui('ui.e5cdc35220da')}>{JSON.stringify(report, null, 2)}</pre>
      )}
      {error && <p role="alert">{error}</p>}
      <p>{ui('ui.4ceb034a58b4')}</p>
    </section>
  );
}
