import { EducationEditor } from '../education/EducationEditor';
import { StoryboardEditor } from '../storyboard/StoryboardEditor';
import { TimelineEditor } from '../media/timeline/TimelineEditor';
import { MediaProfiles } from '../media/profiles/MediaProfiles';
import { NarrativeEditor } from '../narrative/NarrativeEditor';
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
        if (active) setError('Нет доступа к проекту или проект не найден.');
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
        failure instanceof Error && ['HTTP 409', 'HTTP 412'].includes(failure.message)
          ? 'Проект изменился. Обновите данные и повторите действие.'
          : 'Действие недоступно. Проверьте права и подтвердите MFA в разделе «Аккаунт».',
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
          Выберите участника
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
        Тип правообладателя
        <select
          className="cds--select-input"
          aria-label="Тип правообладателя"
          name="holderKind"
          defaultValue={kind}
        >
          <option value="person">Физическое лицо</option>
          <option value="organization">Юридическое лицо</option>
        </select>
      </label>
      <label>
        Имя или название правообладателя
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
    <section aria-label="Управление проектами">
      <h1>Проекты</h1>
      <p>Компания VEGA</p>
      {busy && <p role="status">Сохранение…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <Button kind="ghost" onClick={() => open('')}>
        Список проектов
      </Button>
      <Button kind="ghost" onClick={() => void run(refresh)}>
        Обновить проекты
      </Button>
      {!selected && (
        <>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <Button kind="ghost" onClick={() => open(item.id)}>
                  {item.name}
                </Button>{' '}
                — {stateLabels[item.status]}, версия {item.version}
              </li>
            ))}
          </ul>
          {items.length === 0 && !error && <p>Доступных проектов пока нет.</p>}
          {session.role === 'admin' &&
            form(
              'Создать проект',
              <>
                <Input name="projectName" label="Название проекта" />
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
      {selected && !project && !error && <p role="status">Загрузка проекта…</p>}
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
            Проект: {project.name}. Состояние: {stateLabels[project.status]}. Версия:{' '}
            {project.version}.
          </p>
          <p>
            Правообладатель:{' '}
            {project.rights_holder_kind === 'person' ? 'физическое лицо' : 'юридическое лицо'} —{' '}
            {project.rights_holder_name}.
          </p>
          <p>
            Утверждения:{' '}
            {project.approvalsPaused ? 'приостановлены' : 'доступны назначенному утверждающему'}.
          </p>
          <h3>Участники проекта</h3>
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
                      Отозвать участие
                    </Button>
                  )}
              </li>
            ))}
          </ul>
          {project.canManage && (
            <>
              <h3>Состояние проекта</h3>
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
                        setMessage('Состояние проекта изменено.');
                      })
                    }
                  >
                    {label}
                  </Button>
                ))}
              <p>Удаление здесь только запрашивается. Физическое удаление не выполняется.</p>
              {project.status !== 'deleting' &&
                form(
                  'Копировать структуру проекта',
                  <>
                    <Input name="copyName" label="Название копии" />
                    {personSelect('copyApprover', 'Утверждающий копии')}
                    <p>
                      Копируются настройки и структура. Тексты, лицензируемые материалы, прежние
                      grants и сервисные ключи не переносятся.
                    </p>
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
                    Название проекта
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
                  setMessage('Настройки сохранены.');
                },
              )}
              {form(
                'Заменить утверждающего',
                <>
                  {personSelect('nextApprover', 'Новый утверждающий')}
                  <Input name="reason" label="Причина замены" />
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
                  setMessage('Утверждающий заменён.');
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
                  setMessage('Участник добавлен. Права доступа настраиваются отдельно.');
                },
              )}
              {session.role === 'admin' && (
                <>
                  {form(
                    'Выдать правило доступа',
                    <>
                      {personSelect('principal', 'Участник для правила')}
                      <label>
                        Действие
                        <select aria-label="Действие" name="action">
                          <option value="projects.read">Просмотр проекта</option>
                          <option value="projects.manage">Управление проектом</option>
                          <option value="works.read">Чтение текстов</option>
                          <option value="works.write">Редактирование текстов</option>
                          <option value="works.export">Экспорт текстов</option>
                          <option value="ai.run">Запуск AI</option>
                          <option value="works.approve">
                            Утверждение (также требуется назначение)
                          </option>
                        </select>
                      </label>
                      <label>
                        Правило
                        <select aria-label="Правило" name="effect">
                          <option value="allow">Разрешить</option>
                          <option value="deny">Запретить</option>
                        </select>
                      </label>
                      <label>
                        Действует до (необязательно)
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
                      setMessage('Правило сохранено.');
                    },
                  )}
                  <h3>Правила этого проекта</h3>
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
                            Отозвать правило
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
