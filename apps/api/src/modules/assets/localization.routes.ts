import type { FastifyInstance } from 'fastify';
import {
  Localization,
  LanguageLayouts,
  TranslationJobs,
  AiService,
  Works,
  type IdentityService,
  type VisualBibles,
} from '@vega/application';
import { editionLocales, type GlossaryTerm } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureLocalization(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const works = new Works(bibles.projects.pool, identity),
    service = new Localization(works),
    ai = new AiService(works),
    jobs = new TranslationJobs(service, ai),
    layouts = new LanguageLayouts(service),
    route = privateRoutes(server, identity);
  const uuid = { type: 'string', format: 'uuid' },
    text = { type: 'string', minLength: 1, maxLength: 100000 },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/localization';
  const body = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
    type: 'object',
    additionalProperties: false,
    required,
    properties,
  });
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('GET', base + '/candidates', { params }, (a, _b, _id, r) =>
    service.candidates(a, project(r)),
  );
  route(
    'POST',
    base + '/sources',
    {
      params,
      body: body({ workId: uuid, branchId: uuid, nodeId: uuid, locale: { enum: editionLocales } }),
    },
    (a, b, _id, r) =>
      service.source(
        a,
        {
          organizationId: a.organizationId,
          projectId: project(r),
          workId: b.workId as string,
          branchId: b.branchId as string,
        },
        b.nodeId as string,
        b.locale as string,
      ),
  );
  route('GET', base + '/sources/:id', { params }, (a, _b, id, r) => service.get(a, project(r), id));
  route(
    'POST',
    base + '/sources/:id/targets',
    {
      params,
      body: body({
        locale: { enum: editionLocales },
        text,
        expectedVersion: { type: 'integer', minimum: 0 },
      }),
    },
    (a, b, id, r) =>
      service.target(a, project(r), id, b as unknown as Parameters<Localization['target']>[3]),
  );
  route(
    'POST',
    base + '/sources/:id/approve',
    {
      params,
      body: body(
        {
          targetId: uuid,
          kind: { enum: ['text', 'layout'] },
          hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          proofId: uuid,
        },
        ['targetId', 'kind', 'hash'],
      ),
    },
    (a, b, id, r) =>
      service.approve(
        a,
        project(r),
        id,
        b.targetId as string,
        b.kind as 'text' | 'layout',
        b.hash as string,
        b.proofId as string | undefined,
      ),
  );
  route(
    'POST',
    base + '/sources/:id/layout-check',
    {
      params,
      body: body({
        targetId: uuid,
        widthMm: { type: 'number', minimum: 10, maximum: 1000 },
        heightMm: { type: 'number', minimum: 10, maximum: 1000 },
        fontSizePt: { type: 'number', minimum: 6, maximum: 72 },
      }),
    },
    (a, b, id, r) =>
      layouts.check(a, project(r), id, b.targetId as string, {
        widthMm: b.widthMm as number,
        heightMm: b.heightMm as number,
        fontSizePt: b.fontSizePt as number,
      }),
  );
  route(
    'POST',
    base + '/sources/:id/proof',
    { params, body: body({ proofId: uuid }) },
    (a, b, id, r) => layouts.get(a, project(r), id, b.proofId as string),
  );
  route(
    'GET',
    base + '/sources/:id/memory',
    {
      params,
      querystring: {
        type: 'object',
        required: ['locale'],
        properties: { locale: { enum: editionLocales } },
      },
    },
    (a, _b, id, r) => service.memory(a, project(r), id, (r.query as { locale: string }).locale),
  );
  route(
    'GET',
    base + '/glossary/:id',
    { params: { type: 'object', properties: { projectId: uuid, id: { enum: editionLocales } } } },
    (a, _b, id, r) => service.glossary(a, project(r), id),
  );
  route(
    'POST',
    base + '/glossary/:id',
    {
      params: { type: 'object', properties: { projectId: uuid, id: { enum: editionLocales } } },
      body: body({
        terms: { type: 'array', maxItems: 200, items: { type: 'object' } },
        expectedVersion: { type: 'integer', minimum: 0 },
      }),
    },
    (a, b, id, r) =>
      service.saveGlossary(
        a,
        project(r),
        id,
        b.terms as GlossaryTerm[],
        b.expectedVersion as number,
      ),
  );
  route(
    'POST',
    base + '/sources/:id/batch',
    {
      params,
      body: body({
        key: { type: 'string', minLength: 1, maxLength: 100 },
        context: { type: 'string', maxLength: 2000 },
        gender: { type: 'string', maxLength: 2000 },
        character: { type: 'string', maxLength: 2000 },
      }),
    },
    async (a, b, id, r) => {
      const quotes: Record<string, string> = {};
      for (const locale of editionLocales)
        quotes[locale] = (
          await ai.budget.quote(
            a,
            project(r),
            'localization.translate-fake-1',
            'localization.translate',
            10000,
          )
        ).id;
      return jobs.batch(a, project(r), id, b.key as string, quotes, {
        context: b.context as string,
        gender: b.gender as string,
        character: b.character as string,
      });
    },
  );
}
