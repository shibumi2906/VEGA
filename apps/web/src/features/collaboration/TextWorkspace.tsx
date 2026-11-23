import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { VersionsPanel } from '../versions/VersionsPanel';
import { ToolsPanel } from '../screenplay/tools/ToolsPanel';
import { StructureViews } from '../screenplay/views/StructureViews';
import { PageView } from '../screenplay/pagination/PageView';
import { ProductionPanel } from '../screenplay/pagination/ProductionPanel';
import { useEffect, useRef, useState } from 'react';
import { CommentsPanel } from '../comments/CommentsPanel';
import { TextSyncClient, type TextNode } from '@vega/editor';
import type { SessionInfo } from '@vega/contracts';
export interface TextScope {
  projectId: string;
  workId: string;
  branchId: string;
}
export interface OpenDocument {
  id: string;
  epoch: string;
  version: number;
  nodes: TextNode[];
}
export async function textRequest(
  path: string,
  csrf: string,
  body?: unknown,
  idempotencyKey?: string,
) {
  const r = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': csrf,
            ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
            ...(typeof body === 'object' && body !== null && 'expectedVersion' in body
              ? { 'if-match': `"v${body.expectedVersion}"` }
              : {}),
          },
          body: JSON.stringify(body),
        },
  );
  if (!r.ok) throw new Error(`${r.status}: ${JSON.stringify(await r.json())}`);
  return r.json();
}
export const textBase = (scope: TextScope) =>
  `/v1/projects/${scope.projectId}/works/${scope.workId}/branches/${scope.branchId}`;
export function TextWorkspace({ projectId, session }: { projectId: string; session: SessionInfo }) {
  const [items, setItems] = useState<{ workId: string; branchId: string; title: string }[]>([]),
    [selection, setSelection] = useState<{ scope: TextScope; document: OpenDocument } | null>(null),
    [historyScope, setHistoryScope] = useState<TextScope | null>(null),
    [error, setError] = useState('');
  const refresh = () =>
    textRequest(`/v1/projects/${projectId}/text-documents`, session.csrfToken)
      .then((data) => setItems(data.items))
      .catch((e) => setError(operatorError(e)));
  useEffect(() => {
    void refresh();
  }, [projectId]);
  const open = async (scope: TextScope) => {
    try {
      const document = await textRequest(
        textBase(scope) + '/working-document',
        session.csrfToken,
        {},
      );
      setSelection({ scope, document });
      setHistoryScope(null);
      setError('');
    } catch (e) {
      setError(operatorError(e));
    }
  };
  return (
    <section aria-label={ui('ui.399e6bf7e29d')}>
      <h3>{ui('ui.399e6bf7e29d')}</h3>
      <button onClick={() => void refresh()}>{ui('ui.cf9d582ec215')}</button>
      <button
        onClick={() =>
          void (async () => {
            try {
              const r = await textRequest(
                `/v1/projects/${projectId}/text-documents`,
                session.csrfToken,
                { title: 'Новый сценарий' },
              );
              await refresh();
              setSelection(r);
              setHistoryScope(null);
            } catch (e) {
              setError(operatorError(e));
            }
          })()
        }
      >
        {ui('ui.5092fb558f49')}
      </button>
      <ul>
        {items.map((i) => (
          <li key={i.branchId}>
            <button
              onClick={() => void open({ projectId, workId: i.workId, branchId: i.branchId })}
            >
              {i.title}
            </button>
            <button
              onClick={() => {
                setSelection(null);
                setHistoryScope({ projectId, workId: i.workId, branchId: i.branchId });
              }}
            >
              {ui('ui.a53e7e8dfa13')}
              {i.title}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      {historyScope && (
        <VersionsPanel
          key={'history-' + historyScope.branchId}
          scope={historyScope}
          csrf={session.csrfToken}
          sequence={() => 0}
          documentId=""
          epoch=""
        />
      )}
      {selection && (
        <TextRoom
          key={selection.document.id + selection.document.epoch}
          {...selection}
          session={session}
        />
      )}
    </section>
  );
}
export function TextRoom({
  scope,
  document,
  session,
}: {
  scope: TextScope;
  document: OpenDocument;
  session: SessionInfo;
}) {
  const client = useRef<TextSyncClient | null>(null),
    [nodes, setNodes] = useState(document.nodes),
    [status, setStatus] = useState('Подключение'),
    [presence, setPresence] = useState(''),
    [exported, setExported] = useState(''),
    [lastCommand, setLastCommand] = useState(''),
    [activeId, setActiveId] = useState(''),
    [completion, setCompletion] = useState('');
  useEffect(() => {
    const query = new URLSearchParams({ ...scope, documentId: document.id, epoch: document.epoch });
    const c = new TextSyncClient(
      location.origin.replace(/^http/, 'ws') + '/v1/collaboration?' + query,
      [session.organizationId, session.userId, document.id].join(':'),
      document.epoch,
      document.nodes,
      () => setNodes(document.nodes.map((n) => ({ ...n, text: c.doc.getText(n.id).toString() }))),
      setStatus,
      setPresence,
    );
    client.current = c;
    void c.start();
    return () => {
      c.close();
      client.current = null;
    };
  }, [document.id, document.epoch]);
  return (
    <section aria-label={ui('ui.344f7d3856e2')}>
      <p role="status">{status}</p>
      <p aria-live="polite">{presence}</p>
      <p>
        {ui('ui.094fcd404348')}
        {document.id}
        {ui('ui.0b1097dbcbc5')}
        {document.epoch}
        {ui('ui.c94667a121b4')}
      </p>
      <label>
        {ui('ui.1a0de1a4a2bb')}
        <input
          list={'names-' + document.id}
          value={completion}
          onChange={(e) => setCompletion(e.target.value)}
        />
      </label>
      <datalist id={'names-' + document.id}>
        {[
          ...new Set(
            nodes
              .filter((n) => ['character', 'scene_heading'].includes(String(n.data.type)))
              .map((n) => n.text ?? ''),
          ),
        ].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <button
        disabled={!activeId}
        onClick={() => {
          try {
            client.current?.setText(activeId, completion);
            setNodes((items) =>
              items.map((n) => (n.id === activeId ? { ...n, text: completion } : n)),
            );
          } catch (e) {
            setStatus(operatorError(e));
          }
        }}
      >
        {ui('ui.4cd9380b7de5')}
      </button>
      {nodes
        .filter((n) => n.kind !== 'root')
        .sort((a, b) => a.position - b.position)
        .map((n) => (
          <label key={n.id}>
            {String(n.data.type ?? n.kind)}
            <textarea
              aria-label={'Текст ' + n.id}
              onFocus={() => setActiveId(n.id)}
              value={n.text ?? ''}
              onSelect={(e) => client.current?.sendPresence(n.id, e.currentTarget.selectionStart)}
              onChange={(e) => {
                try {
                  client.current?.setText(n.id, e.target.value);
                  setNodes((items) =>
                    items.map((item) =>
                      item.id === n.id ? { ...item, text: e.target.value } : item,
                    ),
                  );
                } catch (error) {
                  setStatus(String(error));
                }
              }}
            />
          </label>
        ))}
      <button onClick={() => setExported(client.current?.exportLocal() ?? '')}>
        {ui('ui.3038a919a8c4')}
      </button>
      <pre aria-label={ui('ui.75abd720ad61')}>{exported}</pre>
      <PageView
        nodes={nodes}
        jump={(id, offset) => {
          const el = window.document.querySelector<HTMLTextAreaElement>(
            '[aria-label="Текст ' + id + '"]',
          );
          el?.focus();
          el?.setSelectionRange(offset, offset);
          el?.scrollIntoView({ block: 'center' });
        }}
      />
      <StructureViews
        nodes={nodes}
        jump={(id) => {
          const el = window.document.querySelector<HTMLTextAreaElement>(
            '[aria-label="Текст ' + id + '"]',
          );
          el?.focus();
          el?.scrollIntoView({ block: 'center' });
        }}
        command={async (command) => {
          try {
            const c = client.current;
            if (!c || !status.startsWith('В облаке')) throw new Error('Дождитесь ACK');
            const result = await textRequest(
              textBase(scope) + '/scene-commands',
              session.csrfToken,
              {
                documentId: document.id,
                epoch: document.epoch,
                expectedVersion: c.version,
                sequence: c.sequence,
                command,
              },
            );
            setLastCommand(result.id);
            setStatus('Ожидание обновления структуры');
          } catch (e) {
            setStatus(operatorError(e));
          }
        }}
      />
      <button
        disabled={!lastCommand}
        onClick={() =>
          void (async () => {
            try {
              const c = client.current!;
              await textRequest(textBase(scope) + '/scene-commands', session.csrfToken, {
                documentId: document.id,
                epoch: document.epoch,
                expectedVersion: c.version,
                sequence: c.sequence,
                command: { type: 'undo', commandId: lastCommand },
              });
              setLastCommand('');
            } catch (e) {
              setStatus(operatorError(e));
            }
          })()
        }
      >
        {ui('ui.e28da4286300')}
      </button>
      <ToolsPanel scope={scope} document={document} csrf={session.csrfToken} />
      <VersionsPanel
        scope={scope}
        currentDocument={nodes}
        csrf={session.csrfToken}
        sequence={() => client.current?.sequence ?? 0}
        documentId={document.id}
        epoch={document.epoch}
      />
      <CommentsPanel scope={scope} document={document} csrf={session.csrfToken} />
      <ProductionPanel
        scope={scope}
        csrf={session.csrfToken}
        nodes={nodes}
        jump={(id, offset) => {
          const el = window.document.querySelector<HTMLTextAreaElement>(
            '[aria-label="Текст ' + id + '"]',
          );
          el?.focus();
          el?.setSelectionRange(offset, offset);
        }}
      />
      <p>{ui('ui.bdff9d37c545')}</p>
    </section>
  );
}
