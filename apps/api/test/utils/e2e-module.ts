import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { AllExceptionsFilter } from '../../src/common/all-exceptions.filter';
import { ConvertEmptyStringsToNullMiddleware } from '../../src/common/middleware/convert-empty-strings-to-null.middleware';
import { requestIdMiddleware } from '../../src/common/middleware/request-id.middleware';
import {
  API_GLOBAL_PREFIX,
  API_PREFIX_EXCLUDES,
} from '../../src/common/openapi/openapi.builder';
import { createGlobalValidationPipe } from '../../src/common/pipes/api-validation.pipe';
import { DRIZZLE, POSTGRES_CLIENT } from '../../src/drizzle/drizzle.module';
// PGlite imports removed from static scope to prevent Node from evaluating
// ES modules when PGlite is not in use (avoids ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG)
import * as schema from '@herobm/db-schema';
import * as fs from 'fs';
import * as path from 'path';

export async function createE2eModule(): Promise<TestingModuleBuilder> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
  });

  if (process.env.USE_PGLITE === 'true') {
    const candidatePath = path.resolve(__dirname, '../../.pglite-snapshot.bin');
    const snapshotPath = fs.existsSync(candidatePath)
      ? candidatePath
      : path.join(process.cwd(), '.pglite-snapshot.bin');
    if (!fs.existsSync(snapshotPath)) {
      throw new Error(
        'PGlite snapshot not found. Did you forget to run generate-snapshot.ts?',
      );
    }
    const buffer = fs.readFileSync(snapshotPath);
    const suiteSnapshot = new File([buffer], 'snapshot.tar');

    // Dynamically import PGlite only when needed
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle: drizzlePglite } = await import('drizzle-orm/pglite');

    const client = new PGlite({ loadDataDir: suiteSnapshot });
    await client.waitReady;
    const db = drizzlePglite({ client, schema, casing: 'snake_case' });

    builder = builder
      .overrideProvider(DRIZZLE)
      .useValue(db)
      .overrideProvider(POSTGRES_CLIENT)
      .useValue({ end: async () => await client.close() });
  }

  return builder;
}

export function setupE2eApp(
  app: INestApplication,
  options?: { globalPrefix?: boolean },
) {
  app.use(requestIdMiddleware);
  if (options?.globalPrefix !== false) {
    app.setGlobalPrefix(API_GLOBAL_PREFIX, {
      exclude: API_PREFIX_EXCLUDES,
    });
  }
  app.useGlobalFilters(new AllExceptionsFilter());
  const emptyStringMiddleware = new ConvertEmptyStringsToNullMiddleware();
  app.use(emptyStringMiddleware.use.bind(emptyStringMiddleware));
  app.useGlobalPipes(createGlobalValidationPipe());
}
