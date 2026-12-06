/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/ban-ts-comment -- External API integration boundaries where exact types are unknown. */
export {};
import * as dotenv from 'dotenv';
import * as path from 'path';
dotenv.config({
  path: path.resolve(
    __dirname,
    '../../../../' + (process.env.ENV_FILE || '.env'),
  ),
});

// Imports will be dynamic to allow dotenv to run first

async function generateDocs() {
  process.env.USE_PGLITE = 'true';
  process.env.JWT_SECRET = 'dummy_secret_for_openapi_generation';
  const { Test } = require('@nestjs/testing');
  // @ts-ignore
  const { AppModule } = require('../app.module');
  // @ts-ignore
  const { DRIZZLE, POSTGRES_CLIENT } = require('../drizzle/drizzle.module');
  const {
    API_GLOBAL_PREFIX,
    API_PREFIX_EXCLUDES,
    buildOpenApiDocument,
  } = require('../common/openapi/openapi.builder');
  const fs = require('fs');

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(POSTGRES_CLIENT)
    .useValue({ end: async () => {} })
    .overrideProvider(DRIZZLE)
    .useValue({
      query: { casbinRules: { findMany: async () => [] } },
      select: () => ({ from: () => [] }),
    })
    .compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix(API_GLOBAL_PREFIX, {
    exclude: API_PREFIX_EXCLUDES,
  });
  const document = buildOpenApiDocument(app);
  const serialized = JSON.stringify(document, null, 2);

  if (process.env.OPENAPI_OUT_PATH) {
    const outPath = path.resolve(process.env.OPENAPI_OUT_PATH);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, serialized);
    console.log(`Wrote openapi.json to ${outPath}`);
  } else {
    const outPath1 = path.resolve(
      __dirname,
      '../../../../apps/ops-portal/public/openapi.json',
    );
    const outPath2 = path.resolve(
      __dirname,
      '../../../../docs/developers/openapi.json',
    );
    fs.writeFileSync(outPath1, serialized);
    fs.writeFileSync(outPath2, serialized);
    console.log(`Wrote openapi.json to ${outPath1} and ${outPath2}`);
  }
  await app.close();
  console.log('Successfully generated openapi.json');
  process.exit(0);
}

generateDocs().catch((e) => {
  console.error('ERROR:', e);
  process.exit(1);
});
