import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { WorkingDocuments, type IdentityService, type Works } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureTextDocuments(
  server: FastifyInstance,
  identity: IdentityService,
  works: Works,
) {
  const route = privateRoutes(server, identity);
  const params = {
    type: 'object',
    required: ['projectId'],
    properties: { projectId: { type: 'string', format: 'uuid' } },
    additionalProperties: false,
  };
  const base = '/v1/projects/:projectId/text-documents';
  route('GET', base, { params }, async (actor, _b, _id, request) =>
    works.projects.run(actor, async (c) => {
      const projectId = (request.params as { projectId: string }).projectId;
      await works.projects.load(c, actor, projectId, 'projects.read');
      const rows = (
        await c.query<{ workId: string; branchId: string; title: string; branchName: string }>(
          `SELECT w.id AS "workId",b.id AS "branchId",w.title,b.name AS "branchName" FROM works w JOIN work_branches b ON b.work_id=w.id AND b.organization_id=w.organization_id WHERE w.project_id=$1 ORDER BY w.id,(b.name='main') DESC,b.name,b.id LIMIT 100`,
          [projectId],
        )
      ).rows;
      const items = [];
      for (const row of rows)
        if (
          await works.projects.access.check(works.projects.principal(actor), 'works.read', {
            organizationId: actor.organizationId,
            projectId,
            workId: row.workId,
          })
        )
          items.push(row);
      return { items };
    }),
  );
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        properties: { title: { type: 'string', minLength: 1, maxLength: 200 } },
        required: ['title'],
        additionalProperties: false,
      },
    },
    async (actor, body, _id, request) => {
      const scope = await works.projects.run(actor, async (c) => {
        const projectId = (request.params as { projectId: string }).projectId;
        await works.projects.load(c, actor, projectId, 'works.write', true);
        const scope = await works.repository.create(
            c,
            actor.organizationId,
            projectId,
            body.title as string,
          ),
          root = randomUUID();
        await works.repository.snapshot(c, scope, null, [
          { id: root, parentId: null, kind: 'root', position: 0, data: {} },
          {
            id: randomUUID(),
            parentId: root,
            kind: 'scene',
            position: 0,
            data: { type: 'scene_heading' },
            text: 'INT. НОВАЯ СЦЕНА — ДЕНЬ',
          },
          {
            id: randomUUID(),
            parentId: root,
            kind: 'scene',
            position: 1,
            data: { type: 'action' },
            text: '',
          },
        ]);
        return scope;
      });
      return { scope, document: await new WorkingDocuments(works).open(actor, scope) };
    },
  );
}
