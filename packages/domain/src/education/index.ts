import { validateRef, type VersionRef } from '../adaptations/index.js';
export interface EducationTask {
  id: string;
  title: string;
  prompt: string;
  goal: string;
  difficulty: number;
  timeMinutes: number;
  answerType: 'short' | 'choice' | 'drawing' | 'activity';
  choices: string[];
  rubric: { id: string; criterion: string; maxPoints: number }[];
  sources: VersionRef[];
  illustrations: { assetVersionId: string; alt: string; caption: string }[];
}
export interface LearnerDocument {
  schemaVersion: 1;
  format: 'workbook' | 'cards' | 'test' | 'lesson';
  title: string;
  language: string;
  direction: 'ltr' | 'rtl';
  ageMin: number;
  ageMax: number;
  goal: string;
  tasks: EducationTask[];
}
export interface TeacherKey {
  schemaVersion: 1;
  learnerRevisionId: string;
  learnerHash: string;
  answers: {
    taskId: string;
    answer: string;
    explanation: string;
    rubricId: string;
    points: number;
  }[];
}
function keys(value: object, allowed: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k)) ||
    allowed.some((k) => !Object.hasOwn(value, k))
  )
    throw new Error('EDUCATION_SCHEMA_INVALID');
}
function text(s: string, max = 4000) {
  if (typeof s !== 'string' || !s.trim() || s.length > max)
    throw new Error('EDUCATION_TEXT_REQUIRED');
}
const uuid = (s: string) => /^[a-f0-9-]{36}$/i.test(s);
export function validateLearner(d: LearnerDocument) {
  keys(d, [
    'schemaVersion',
    'format',
    'title',
    'language',
    'direction',
    'ageMin',
    'ageMax',
    'goal',
    'tasks',
  ]);
  if (
    d.schemaVersion !== 1 ||
    !['workbook', 'cards', 'test', 'lesson'].includes(d.format) ||
    !['ltr', 'rtl'].includes(d.direction) ||
    !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(d.language) ||
    !Number.isInteger(d.ageMin) ||
    !Number.isInteger(d.ageMax) ||
    d.ageMin < 2 ||
    d.ageMax > 99 ||
    d.ageMin > d.ageMax ||
    !Array.isArray(d.tasks) ||
    !d.tasks.length ||
    d.tasks.length > 300
  )
    throw new Error('EDUCATION_DOCUMENT_INVALID');
  text(d.title, 300);
  text(d.goal);
  const ids = new Set<string>();
  const id = (s: string) => {
    if (!uuid(s) || ids.has(s)) throw new Error('EDUCATION_ID_INVALID');
    ids.add(s);
  };
  for (const t of d.tasks) {
    keys(t, [
      'id',
      'title',
      'prompt',
      'goal',
      'difficulty',
      'timeMinutes',
      'answerType',
      'choices',
      'rubric',
      'sources',
      'illustrations',
    ]);
    id(t.id);
    text(t.title, 300);
    text(t.prompt);
    text(t.goal);
    if (
      !Number.isInteger(t.difficulty) ||
      t.difficulty < 1 ||
      t.difficulty > 5 ||
      !Number.isFinite(t.timeMinutes) ||
      t.timeMinutes < 1 ||
      t.timeMinutes > 240 ||
      !['short', 'choice', 'drawing', 'activity'].includes(t.answerType) ||
      !Array.isArray(t.choices) ||
      t.choices.length > 20 ||
      (t.answerType === 'choice' && t.choices.length < 2) ||
      !Array.isArray(t.rubric) ||
      !t.rubric.length ||
      t.rubric.length > 20 ||
      !Array.isArray(t.sources) ||
      t.sources.length > 30 ||
      !Array.isArray(t.illustrations) ||
      t.illustrations.length > 20
    )
      throw new Error('EDUCATION_TASK_INVALID');
    for (const c of t.choices) text(c, 1000);
    for (const r of t.rubric) {
      keys(r, ['id', 'criterion', 'maxPoints']);
      id(r.id);
      text(r.criterion, 1000);
      if (!Number.isFinite(r.maxPoints) || r.maxPoints <= 0 || r.maxPoints > 100)
        throw new Error('EDUCATION_RUBRIC_INVALID');
    }
    for (const ref of t.sources) validateRef(ref);
    for (const image of t.illustrations) {
      keys(image, ['assetVersionId', 'alt', 'caption']);
      if (!uuid(image.assetVersionId)) throw new Error('EDUCATION_IMAGE_INVALID');
      text(image.alt, 1000);
      if (typeof image.caption !== 'string' || image.caption.length > 1000)
        throw new Error('EDUCATION_CAPTION_INVALID');
    }
  }
}
export function validateTeacherKey(k: TeacherKey) {
  keys(k, ['schemaVersion', 'learnerRevisionId', 'learnerHash', 'answers']);
  if (
    k.schemaVersion !== 1 ||
    !uuid(k.learnerRevisionId) ||
    !/^[a-f0-9]{64}$/.test(k.learnerHash) ||
    !Array.isArray(k.answers) ||
    k.answers.length > 6000
  )
    throw new Error('EDUCATION_KEY_INVALID');
  for (const a of k.answers) {
    keys(a, ['taskId', 'answer', 'explanation', 'rubricId', 'points']);
    if (
      !uuid(a.taskId) ||
      !uuid(a.rubricId) ||
      !Number.isFinite(a.points) ||
      a.points < 0 ||
      a.points > 100
    )
      throw new Error('EDUCATION_ANSWER_INVALID');
    text(a.answer);
    text(a.explanation);
  }
}
export function learnerDto(d: LearnerDocument): LearnerDocument {
  validateLearner(d);
  return structuredClone(d);
}
export function educationTemplate(id: () => string): LearnerDocument {
  return {
    schemaVersion: 1,
    format: 'workbook',
    title: 'Learning workbook',
    language: 'en',
    direction: 'ltr',
    ageMin: 7,
    ageMax: 10,
    goal: 'Observe and describe an original scene',
    tasks: [
      {
        id: id(),
        title: 'Observation',
        prompt: 'Describe the setting in your own words.',
        goal: 'Identify two details in a scene',
        difficulty: 1,
        timeMinutes: 5,
        answerType: 'short',
        choices: [],
        rubric: [{ id: id(), criterion: 'Names two observable details', maxPoints: 2 }],
        sources: [],
        illustrations: [],
      },
    ],
  };
}
