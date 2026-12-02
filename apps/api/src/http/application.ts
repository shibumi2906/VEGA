import { configureAdaptations } from '../modules/works/adaptations.routes.js';
import { Adaptations } from '@vega/application';
import { configureDirector } from '../modules/works/director.routes.js';
import { configureBooks } from '../modules/works/books.routes.js';
import { Books } from '@vega/application';
import { Director } from '@vega/application';
import { configureCanon } from '../modules/canon/routes.js';
import { configureImports } from '../modules/imports/routes.js';
import { Imports, DockerImportParser, type ImportParser } from '@vega/application';
import { attachCollaboration } from '@vega/collaboration';
import { configureTextDocuments } from '../modules/works/text.routes.js';
import { configureSyncRoutes } from '../modules/works/sync.routes.js';
import { configureComments } from '../modules/works/comments.routes.js';
import { configureTasks } from '../modules/operations/tasks.routes.js';
import { Collaboration } from '@vega/application';
import { Canon } from '@vega/application';
import { configureSeeds } from '../modules/projects/seed.routes.js';
import { Seeds } from '@vega/application';
import { configureJobs } from '../modules/operations/jobs.routes.js';
import { Jobs } from '@vega/application';
import { configureIdempotency } from './private-routes.js';
import { Idempotency } from '@vega/application';
import { configureAssets } from '../modules/assets/routes.js';
import { configureVisual } from '../modules/assets/visual.routes.js';
import { VisualBibles, Rights } from '@vega/application';
import { Assets } from '@vega/application';
import { configureWorks } from '../modules/works/routes.js';
import { Works } from '@vega/application';
import { configureOperations } from '../modules/operations/routes.js';
import { Operations } from '@vega/application';
import { configureProjects } from '../modules/projects/routes.js';
import { Projects } from '@vega/application';
import { configureAccess } from '../modules/access/routes.js';
import { AccessService } from '@vega/application';
import { configureWeb } from './web.js';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../app.module.js';
import { configureFoundation, httpErrorHandler, notFoundHandler } from './foundation.js';
import type { IdentityService } from '@vega/application';
import { configureIdentity } from '../modules/identity/routes.js';
import { AiCredentials } from '@vega/application';
import type { GeminiImageProvider } from '@vega/application';
import { configureAiCredentials } from '../modules/operations/ai-credentials.routes.js';
import { CreativeStudio, type CreativeProvider } from '@vega/application';
import { OpenAiCreativeProvider } from '../adapters/openai-creative.js';
import { configureCreative } from '../modules/operations/creative.routes.js';
class FoundationAdapter extends FastifyAdapter {
  override setErrorHandler(): ReturnType<FastifyAdapter['setErrorHandler']> {
    return super.setErrorHandler(httpErrorHandler);
  }
  override setNotFoundHandler(): ReturnType<FastifyAdapter['setNotFoundHandler']> {
    return super.setNotFoundHandler(notFoundHandler);
  }
}
export async function createApplication(
  options: Parameters<typeof configureFoundation>[1] & {
    identity?: IdentityService;
    storage?: ConstructorParameters<typeof Assets>[1];
    contentPool?: IdentityService['pool'];
    webDirectory?: string;
    https?: { key: Buffer; cert: Buffer };
    /** Only for a proxy on the same host; the HTTP listener must remain on loopback. */
    trustedLoopbackProxy?: boolean;
    importParser?: ImportParser;
    aiCredentialEncryptionKey?: string;
    geminiProviderFactory?: (key: string) => GeminiImageProvider;
    enableCreativeGeneration?: boolean;
    creativeProviderFactory?: (key: string) => CreativeProvider;
  } = { ready: async () => false },
) {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FoundationAdapter({
      ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
      ...(options.https ? { https: options.https } : {}),
      ...(options.trustedLoopbackProxy ? { trustProxy: '127.0.0.1' } : {}),
    }),
    { logger: false, ...(options.https ? { httpsOptions: options.https } : {}) },
  );
  await app.init();
  if (options.identity) {
    const collaboration = new Collaboration(
      new Works(options.contentPool ?? options.identity.pool, options.identity),
    );
    const close = attachCollaboration(
      app.getHttpAdapter().getInstance().server,
      options.identity,
      collaboration,
    );
    configureSyncRoutes(app.getHttpAdapter().getInstance(), options.identity, collaboration);
    configureComments(app.getHttpAdapter().getInstance(), options.identity, collaboration);
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('preClose', async () => {
        close();
      });
  }
  configureFoundation(app.getHttpAdapter().getInstance(), options);
  if (options.identity) {
    const works = new Works(options.contentPool ?? options.identity.pool, options.identity);
    configureAiCredentials(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new AiCredentials(works.projects, options.aiCredentialEncryptionKey, 'gemini'),
    );
    configureCreative(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new CreativeStudio(
        works,
        new AiCredentials(works.projects, options.aiCredentialEncryptionKey),
        options.creativeProviderFactory ??
          (options.enableCreativeGeneration ? (key) => new OpenAiCreativeProvider(key) : undefined),
        options.storage ? new Rights(new Assets(works.projects, options.storage)) : undefined,
      ),
    );
  }
  if (options.identity)
    configureAiCredentials(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new AiCredentials(
        new Projects(options.contentPool ?? options.identity.pool, options.identity),
        options.aiCredentialEncryptionKey,
      ),
    );
  if (options.identity && options.storage)
    configureVisual(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new VisualBibles(
        new Rights(
          new Assets(
            new Projects(options.contentPool ?? options.identity.pool, options.identity),
            options.storage,
          ),
        ),
      ),
      options.aiCredentialEncryptionKey,
      options.geminiProviderFactory,
    );
  if (options.identity)
    configureAdaptations(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Adaptations(new Works(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity)
    configureDirector(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Director(new Works(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity)
    configureBooks(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Books(new Works(options.contentPool ?? options.identity.pool, options.identity)),
      options.storage
        ? new Assets(
            new Projects(options.contentPool ?? options.identity.pool, options.identity),
            options.storage,
          )
        : undefined,
    );
  if (options.identity)
    configureAi(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new AiService(new Works(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity)
    configureExports(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new ScreenplayExports(
        new Works(options.contentPool ?? options.identity.pool, options.identity),
      ),
    );
  if (options.identity)
    configureTasks(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Projects(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity)
    configureTextDocuments(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Works(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity)
    configureIdempotency(
      app.getHttpAdapter().getInstance(),
      new Idempotency(options.contentPool ?? options.identity.pool),
    );
  if (options.identity)
    configureOperations(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Operations(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity)
    configureAccess(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new AccessService(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity)
    configureProjects(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Projects(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity)
    configureWorks(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Works(options.contentPool ?? options.identity.pool, options.identity),
    );
  if (options.identity && options.storage)
    configureAssets(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Assets(
        new Projects(options.contentPool ?? options.identity.pool, options.identity),
        options.storage,
      ),
    );
  if (options.identity)
    configureJobs(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Jobs(new Projects(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity)
    configureSeeds(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Seeds(new Projects(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity)
    configureCanon(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Canon(new Projects(options.contentPool ?? options.identity.pool, options.identity)),
    );
  if (options.identity) configureIdentity(app.getHttpAdapter().getInstance(), options.identity);
  if (options.identity)
    configureImports(
      app.getHttpAdapter().getInstance(),
      options.identity,
      new Imports(
        new Works(options.contentPool ?? options.identity.pool, options.identity),
        options.importParser ?? new DockerImportParser(),
      ),
    );
  if (options.webDirectory) configureWeb(app.getHttpAdapter().getInstance(), options.webDirectory);
  return app;
}
import { configureExports } from '../modules/works/exports.routes.js';
import { ScreenplayExports } from '@vega/application';
import { configureAi } from '../modules/operations/ai.routes.js';
import { AiService } from '@vega/application';
