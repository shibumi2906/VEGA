import { DistributionCenter } from '../distribution/DistributionCenter';
import { PortabilityPanel } from './portability/PortabilityPanel';
import { SearchPanel } from '../search/SearchPanel';
import { ReleasesPanel } from '../releases/ReleasesPanel';
import { ui } from '@vega/i18n';
import { EducationEditor } from '../education/EducationEditor';
import { StoryboardEditor } from '../storyboard/StoryboardEditor';
import { TimelineEditor } from '../media/timeline/TimelineEditor';
import { MediaProfiles } from '../media/profiles/MediaProfiles';
import { NarrativeEditor } from '../narrative/NarrativeEditor';
import { LocalizationEditor } from '../localization/LocalizationEditor';
import { LayoutEditor } from '../layout/editor/LayoutEditor';
import { ProductionProfiles } from '../releases/profiles/ProductionProfiles';
import { ProductsEditor } from '../products/ProductsEditor';
import { ColoringEditor } from '../coloring/ColoringEditor';
import { DirectorTable } from '../director/DirectorTable';
import { ImpactPanel } from '../adaptations/impact/ImpactPanel';
import { ScreenProfiles } from '../adaptations/ScreenProfiles';
import { BookEditor } from '../books/BookEditor';
import { BibleEditor } from '../visual/bible/BibleEditor';
import { ImageEditor } from '../visual/editor/ImageEditor';
import { VisualVariants } from '../visual/variants/VisualVariants';
import { ComicPages } from '../comics/pages/ComicPages';
import { ApprovalBundle } from '../versions/approval/ApprovalBundle';
import { ScreenplayEditor } from '../screenplay/ScreenplayEditor';
import { ImportReview } from '../imports/ImportReview';
import { TextWorkspace } from '../collaboration/TextWorkspace';
import { TasksPanel } from '../tasks/TasksPanel';
import { CanonExplorer } from '../canon/CanonExplorer';
import { SeedCanon } from '../seed/SeedCanon';
import { JobCenter } from '../jobs/JobCenter';
import { AssetLibrary } from '../assets/AssetLibrary';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiClient } from '@vega/api-client';
import type { SessionInfo, GrantCreate } from '@vega/contracts';
import { Button } from '@carbon/react/es/components/Button/index.js';
import { Form, Input, value } from '../auth/forms';

const api = new ApiClient(location.origin);
const stateLabels: Record<string, string> = {
  active: 'Активен',
  archived: 'В архиве',
  deleting: 'Ожидает удаления',
};
const actionLabels: Record<string, string> = {
  'projects.read': 'Просмотр проекта',
  'projects.manage': 'Управление проектом',
  'access.manage': 'Управление доступом',
  'works.read': 'Чтение текстов',
  'works.write': 'Редактирование текстов',
  'works.export': 'Экспорт текстов',
  'ai.run': 'Запуск AI',
  'works.approve': 'Утверждение',
  'audit.read': 'Просмотр аудита',
};
interface Member {
  id: string;
  email: string;
  state: string;
  user_id?: string;
}
interface ProjectView {
  id: string;
  name: string;
  version: number;
  status: string;
  rights_holder_kind: 'person' | 'organization';
  rights_holder_name: string;
  approver_membership_id: string;
  members: Member[];
  approvalsPaused: boolean;
  canManage: boolean;
}
interface GrantView {
  id: string;
  principal_id: string;
  action: string;
  effect: string;
  project_id: string | null;
}
export function ProjectsScreen({ session }: { session: SessionInfo }) {
  const [items, setItems] = useState<ProjectView[]>([]),
    [project, setProject] = useState<ProjectView | null>(null),
    [members, setMembers] = useState<Member[]>([]),
    [grants, setGrants] = useState<GrantView[]>([]);
  const [selected, setSelected] = useState(
      new URLSearchParams(location.search).get('project') ?? '',
    ),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function refresh() {
    if (selected) setProject((await api.getProject(selected)) as ProjectView);
    else {
      setProject(null);
      setItems(((await api.listProjects()) as { items: ProjectView[] }).items);
    }
  }
  useEffect(() => {
    let active = true;
    setError('');
    setProject(null);
    const request = selected ? api.getProject(selected) : api.listProjects();
    void request
      .then((data) => {
        if (!active) return;
        if (selected) setProject(data as ProjectView);
        else setItems((data as { items: ProjectView[] }).items);
      })
      .catch(() => {
        if (active) setError(ui('ui.d69710de4979'));
      });
    return () => {
      active = false;
    };
  }, [selected]);
  useEffect(() => {
    if (session.role === 'admin') {
      void api
        .listMembers()
        .then((data) => setMembers((data as { items: Member[] }).items))
        .catch(() => setMembers([]));
      void api
        .listGrants()
        .then((data) => setGrants((data as { items: GrantView[] }).items))
        .catch(() => setGrants([]));
    }
  }, [session]);
  function open(id: string) {
    const url = new URL(location.href);
    if (id) url.searchParams.set('project', id);
    else url.searchParams.delete('project');
    history.pushState(null, '', url);
    setSelected(id);
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      await refresh();
    } catch (failure) {
      setError(
        failure instanceof Error &&
          [ui('ui.07d8974323f6'), ui('ui.56dfe8109df8')].includes(failure.message)
          ? ui('ui.cd5ee132cd6d')
          : ui('ui.7cfadbed26f4'),
      );
    } finally {
      setBusy(false);
    }
  }
  const form = (title: string, children: ReactNode, work: (data: FormData) => Promise<void>) => (
    <Form
      key={title + String(project?.version ?? 0)}
      title={title}
      busy={busy}
      submit={(data) => run(() => work(data))}
    >
      {children}
    </Form>
  );
  const people = members.length ? members : (project?.members ?? []);
  const personSelect = (name: string, label: string) => (
    <label>
      {label}
      <select aria-label={label} className="cds--select-input" name={name} required defaultValue="">
        <option value="" disabled>
          {ui('ui.030e30058291')}
        </option>
        {people
          .filter((member) => member.state === 'active')
          .map((member) => (
            <option key={member.id} value={member.user_id ?? member.id}>
              {member.email}
            </option>
          ))}
      </select>
    </label>
  );
  const rights = (kind: 'person' | 'organization' = 'organization', name = '') => (
    <>
      <label>
        {ui('ui.a79d280c2ec3')}
        <select
          className="cds--select-input"
          aria-label={ui('ui.a79d280c2ec3')}
          name="holderKind"
          defaultValue={kind}
        >
          <option value="person">{ui('ui.c2cc7c9c85e4')}</option>
          <option value="organization">{ui('ui.7c03534324e9')}</option>
        </select>
      </label>
      <label>
        {ui('ui.734cd4037df9')}
        <input
          className="cds--text-input"
          name="holderName"
          required
          maxLength={300}
          defaultValue={name}
        />
      </label>
    </>
  );
  return (
    <section aria-label={ui('ui.657288fc6a6b')}>
      <h1>{ui('ui.5029f02d0a94')}</h1>
      <p>{ui('ui.7f00af11adac')}</p>
      {busy && <p role="status">{ui('ui.bd97450c8556')}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <Button kind="ghost" onClick={() => open('')}>
        {ui('ui.e999f5c204d2')}
      </Button>
      <Button kind="ghost" onClick={() => void run(refresh)}>
        {ui('ui.50bead65a705')}
      </Button>
      {!selected && (
        <>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <Button kind="ghost" onClick={() => open(item.id)}>
                  {item.name}
                </Button>{' '}
                — {stateLabels[item.status]}
                {ui('ui.098cf095f5f9')}
                {item.version}
              </li>
            ))}
          </ul>
          {items.length === 0 && !error && <p>{ui('ui.9de2d5125665')}</p>}
          {session.role === 'admin' &&
            form(
              'Создать проект',
              <>
                <Input name="projectName" label={ui('ui.720a7014d17b')} />
                {rights()}
                {personSelect('approver', 'Утверждающий проекта')}
              </>,
              async (data) => {
                const created = (await api.createProject(
                  {
                    name: value(data, 'projectName'),
                    approverUserId: value(data, 'approver'),
                    rightsHolder: {
                      kind: value(data, 'holderKind') as 'person' | 'organization',
                      name: value(data, 'holderName'),
                    },
                  },
                  session.csrfToken,
                )) as { id: string };
                open(created.id);
              },
            )}
        </>
      )}
      {project && <AssetLibrary key={project.id} projectId={project.id} csrf={session.csrfToken} />}
      {selected && !project && !error && <p role="status">{ui('ui.70c033bb226c')}</p>}
      {project && <ScreenplayEditor key={'screenplay-' + project.id} projectId={project.id} />}
      {project && (
        <ImportReview
          key={'imports-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
          userId={session.userId}
        />
      )}
      {project && (
        <TasksPanel projectId={project.id} csrf={session.csrfToken} userId={session.userId} />
      )}
      {project && (
        <TextWorkspace key={'shared-' + project.id} projectId={project.id} session={session} />
      )}
      {project && (
        <CanonExplorer
          key={'explorer-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <SeedCanon key={'canon-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <JobCenter key={'jobs-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <AiPanel
          key={'ai-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
          admin={session.role === 'admin'}
        />
      )}
      {project && (
        <DirectorTable
          key={'director-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <ImpactPanel key={'impact-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <ScreenProfiles
          key={'screen-profile-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <BookEditor key={'books-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <ApprovalBundle
          key={'approval-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <BibleEditor key={'bible-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <ImageEditor key={'image-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <StoryPlanPanel
          key={'plan-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <StoryboardEditor
          key={'storyboard-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <TimelineEditor
          key={'media-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <MediaProfiles
          key={'media-profiles-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <NarrativeEditor
          key={'narrative-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <LocalizationEditor
          key={'localization-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <ProductionProfiles
          key={'production-profiles-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <PortabilityPanel
          key={'portability-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <SearchPanel
          key={'search-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
          userId={session.userId}
        />
      )}
      {project && (
        <ReleasesPanel
          key={'releases-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <DistributionCenter
          key={'distribution-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <LayoutEditor
          key={'layout-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <EducationEditor
          key={'education-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <ProductsEditor
          key={'products-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <ColoringEditor
          key={'coloring-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <ComicPages key={'comics-' + project.id} projectId={project.id} csrf={session.csrfToken} />
      )}
      {project && (
        <VisualVariants
          key={'variants-' + project.id}
          projectId={project.id}
          csrf={session.csrfToken}
        />
      )}
      {project && (
        <>
          <h2>{project.name}</h2>
          <p>
            {ui('ui.bcc91975058c')}
            {project.name}
            {ui('ui.3715dd24fbbe')}
            {stateLabels[project.status]}
            {ui('ui.69b4ded04eee')} {project.version}.
          </p>
          <p>
            {ui('ui.a26447a9d8a2')}{' '}
            {project.rights_holder_kind === 'person' ? 'физическое лицо' : 'юридическое лицо'} —{' '}
            {project.rights_holder_name}.
          </p>
          <p>
            {ui('ui.66979023bfea')}{' '}
            {project.approvalsPaused ? 'приостановлены' : 'доступны назначенному утверждающему'}.
          </p>
          <h3>{ui('ui.8e2fbc67addc')}</h3>
          <ul>
            {project.members.map((member) => (
              <li key={member.id}>
                {member.email} — {member.state === 'active' ? 'участвует' : 'участие отозвано'}
                {member.id === project.approver_membership_id ? ' — утверждающий' : ''}
                {project.canManage &&
                  member.state === 'active' &&
                  member.id !== project.approver_membership_id && (
                    <Button
                      kind="ghost"
                      onClick={() =>
                        void run(async () => {
                          await api.revokeProjectMember(
                            project.id,
                            { userId: member.user_id!, expectedVersion: project.version },
                            session.csrfToken,
                          );
                        })
                      }
                    >
                      {ui('ui.dbcedc304489')}
                    </Button>
                  )}
              </li>
            ))}
          </ul>
          {project.canManage && (
            <>
              <h3>{ui('ui.c563a8034d2e')}</h3>
              {(
                [
                  ['archive', 'Архивировать'],
                  ['restore', 'Восстановить из архива'],
                  ['delete-request', 'Запросить удаление'],
                  ['cancel-delete', 'Отменить удаление'],
                ] as const
              )
                .filter(([action]) =>
                  action === 'archive'
                    ? project.status === 'active'
                    : action === 'restore'
                      ? project.status === 'archived'
                      : action === 'delete-request'
                        ? project.status !== 'deleting'
                        : project.status === 'deleting',
                )
                .map(([action, label]) => (
                  <Button
                    key={action}
                    disabled={busy}
                    kind="secondary"
                    onClick={() =>
                      void run(async () => {
                        await api.projectLifecycle(
                          project.id,
                          { action, expectedVersion: project.version },
                          session.csrfToken,
                        );
                        setMessage(ui('ui.7fe213bf88c4'));
                      })
                    }
                  >
                    {label}
                  </Button>
                ))}
              <p>{ui('ui.396175aa3dfe')}</p>
              {project.status !== 'deleting' &&
                form(
                  'Копировать структуру проекта',
                  <>
                    <Input name="copyName" label={ui('ui.8415b6c4cfe4')} />
                    {personSelect('copyApprover', 'Утверждающий копии')}
                    <p>{ui('ui.1422d573d5f3')}</p>
                  </>,
                  async (data) => {
                    const result = (await api.duplicateProject(
                      project.id,
                      {
                        name: value(data, 'copyName'),
                        approverUserId: value(data, 'copyApprover'),
                      },
                      session.csrfToken,
                    )) as { id: string };
                    open(result.id);
                  },
                )}
              {form(
                'Сохранить настройки',
                <>
                  <label>
                    {ui('ui.720a7014d17b')}
                    <input
                      className="cds--text-input"
                      name="name"
                      required
                      maxLength={200}
                      defaultValue={project.name}
                    />
                  </label>
                  {rights(project.rights_holder_kind, project.rights_holder_name)}
                </>,
                async (data) => {
                  await api.updateProject(
                    project.id,
                    {
                      name: value(data, 'name'),
                      rightsHolder: {
                        kind: value(data, 'holderKind') as 'person' | 'organization',
                        name: value(data, 'holderName'),
                      },
                      expectedVersion: project.version,
                    },
                    session.csrfToken,
                  );
                  setMessage(ui('ui.db022e4a824b'));
                },
              )}
              {form(
                'Заменить утверждающего',
                <>
                  {personSelect('nextApprover', 'Новый утверждающий')}
                  <Input name="reason" label={ui('ui.b236130720a7')} />
                </>,
                async (data) => {
                  await api.replaceApprover(
                    project.id,
                    {
                      userId: value(data, 'nextApprover'),
                      expectedVersion: project.version,
                      reason: value(data, 'reason'),
                    },
                    session.csrfToken,
                  );
                  setMessage(ui('ui.a2608b5c8fff'));
                },
              )}
              {form(
                'Добавить участника в проект',
                personSelect('newMember', 'Добавляемый участник'),
                async (data) => {
                  await api.addProjectMember(
                    project.id,
                    { userId: value(data, 'newMember'), expectedVersion: project.version },
                    session.csrfToken,
                  );
                  setMessage(ui('ui.42968b8d3803'));
                },
              )}
              {session.role === 'admin' && (
                <>
                  {form(
                    'Выдать правило доступа',
                    <>
                      {personSelect('principal', 'Участник для правила')}
                      <label>
                        {ui('ui.6b53aafe28bd')}
                        <select aria-label={ui('ui.6b53aafe28bd')} name="action">
                          <option value="projects.read">{ui('ui.6acca6cc5968')}</option>
                          <option value="projects.manage">{ui('ui.e3f4bb5654fc')}</option>
                          <option value="works.read">{ui('ui.f0ec05ce8c0a')}</option>
                          <option value="works.write">{ui('ui.6cf76b10dc13')}</option>
                          <option value="works.export">{ui('ui.f39cc34dc66b')}</option>
                          <option value="ai.run">{ui('ui.4ad01c627045')}</option>
                          <option value="works.approve">{ui('ui.bde397449065')}</option>
                        </select>
                      </label>
                      <label>
                        {ui('ui.1bcb0f9c020f')}
                        <select aria-label={ui('ui.1bcb0f9c020f')} name="effect">
                          <option value="allow">{ui('ui.241ed4211aa1')}</option>
                          <option value="deny">{ui('ui.500e21b81e00')}</option>
                        </select>
                      </label>
                      <label>
                        {ui('ui.050459ddcb02')}
                        <input name="expires" type="datetime-local" />
                      </label>
                    </>,
                    async (data) => {
                      const expires = value(data, 'expires');
                      await api.createGrant(
                        {
                          principalKind: 'user',
                          principalId: value(data, 'principal'),
                          action: value(data, 'action') as GrantCreate['action'],
                          effect: value(data, 'effect') as 'allow' | 'deny',
                          projectId: project.id,
                          ...(expires ? { expiresAt: new Date(expires).toISOString() } : {}),
                        },
                        session.csrfToken,
                      );
                      setGrants(((await api.listGrants()) as { items: GrantView[] }).items);
                      setMessage(ui('ui.b765c3ef055d'));
                    },
                  )}
                  <h3>{ui('ui.720a0595d9ae')}</h3>
                  <ul>
                    {grants
                      .filter((grant) => grant.project_id === project.id)
                      .map((grant) => (
                        <li key={grant.id}>
                          {people.find(
                            (person) => (person.user_id ?? person.id) === grant.principal_id,
                          )?.email ?? 'Сервисный аккаунт'}
                          : {grant.effect === 'allow' ? 'разрешено' : 'запрещено'} —{' '}
                          {actionLabels[grant.action] ?? 'Действие'}
                          <Button
                            kind="ghost"
                            onClick={() =>
                              void run(async () => {
                                await api.revokeGrant(grant.id, session.csrfToken);
                                setGrants(
                                  ((await api.listGrants()) as { items: GrantView[] }).items,
                                );
                              })
                            }
                          >
                            {ui('ui.f41de1740b17')}
                          </Button>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
import { AiPanel } from '../jobs/proposals/AiPanel';
import { StoryPlanPanel } from '../jobs/proposals/StoryPlanPanel';
