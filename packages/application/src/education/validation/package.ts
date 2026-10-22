import {
  validateLearner,
  validateTeacherKey,
  type LearnerDocument,
  type TeacherKey,
} from '@vega/domain';
export interface EducationIssue {
  code: string;
  location: string;
  severity: 'error' | 'review';
}
const normal = (s: string) => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
function strings(v: unknown, path = ''): { text: string; path: string }[] {
  if (typeof v === 'string') return [{ text: v, path }];
  if (Array.isArray(v)) return v.flatMap((x, i) => strings(x, path + '/' + i));
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => strings(x, path + '/' + k));
  return [];
}
export function validateEducationPackage(
  learner: LearnerDocument,
  key: TeacherKey,
  revisionId: string,
  hash: string,
) {
  const issues: EducationIssue[] = [];
  const add = (code: string, location: string, severity: 'error' | 'review' = 'error') =>
    issues.push({ code, location, severity });
  let learnerValid = true;
  try {
    validateLearner(learner);
  } catch {
    learnerValid = false;
    add('LEARNER_SCHEMA_INVALID', '/learner');
  }
  try {
    validateTeacherKey(key);
  } catch {
    add('KEY_SCHEMA_INVALID', '/teacher');
    return issues;
  }
  if (key.learnerRevisionId !== revisionId)
    add('KEY_REVISION_MISMATCH', '/teacher/learnerRevisionId');
  if (key.learnerHash !== hash) add('KEY_HASH_MISMATCH', '/teacher/learnerHash');
  if (!learnerValid) {
    for (const a of key.answers)
      for (const s of strings(learner)) {
        const answer = normal(a.answer),
          text = normal(s.text);
        if (answer.length >= 3 && text.includes(answer)) add('ANSWER_LEAK', '/learner' + s.path);
      }
    return issues;
  }
  const seen = new Set<string>();
  for (const [i, a] of key.answers.entries()) {
    const task = learner.tasks?.find((t) => t.id === a.taskId),
      rubric = task?.rubric?.find((r) => r.id === a.rubricId),
      loc = '/teacher/answers/' + i;
    if (!task) add('KEY_TASK_MISMATCH', loc + '/taskId');
    if (!rubric) add('KEY_RUBRIC_MISMATCH', loc + '/rubricId');
    if (rubric && a.points !== rubric.maxPoints) add('KEY_POINTS_MISMATCH', loc + '/points');
    if (task?.answerType === 'choice' && !task.choices.includes(a.answer))
      add('KEY_ANSWER_NOT_CHOICE', loc + '/answer');
    const pair = a.taskId + ':' + a.rubricId;
    if (seen.has(pair)) add('KEY_DUPLICATE', loc);
    seen.add(pair);
    const answer = normal(a.answer);
    for (const s of strings(learner)) {
      // Choice options must contain the correct answer without marking it as correct.
      if (/\/choices\/\d+$/.test(s.path)) continue;
      const text = normal(s.text),
        marked = /\b(answer|correct|ответ)\s*[:=]/u.test(text) || /الجواب\s*[:=]/u.test(text);
      if ((answer.length >= 3 && text.includes(answer)) || (marked && text.includes(answer)))
        add('ANSWER_LEAK', '/learner' + s.path);
    }
  }
  for (const [i, t] of (learner.tasks ?? []).entries()) {
    for (const [j, r] of (t.rubric ?? []).entries())
      if (!seen.has(t.id + ':' + r.id))
        add('KEY_COVERAGE_MISSING', `/learner/tasks/${i}/rubric/${j}`);
    if (!t.sources?.length) add('SOURCE_REQUIRED', `/learner/tasks/${i}/sources`, 'review');
    if (learner.ageMin < 8 && t.prompt?.split(/\s+/).length > 30)
      add('AGE_COMPLEXITY_REVIEW', `/learner/tasks/${i}/prompt`, 'review');
    for (const [j, image] of (t.illustrations ?? []).entries())
      if (!image.alt?.trim())
        add('ACCESSIBILITY_ALT_REQUIRED', `/learner/tasks/${i}/illustrations/${j}/alt`);
  }
  return issues;
}
