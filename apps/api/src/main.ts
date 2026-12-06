import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { EnvService } from './common/config/env.service';
import { FileLoggerService } from './common/file-logger.service';
import { ConvertEmptyStringsToNullMiddleware } from './common/middleware/convert-empty-strings-to-null.middleware';
import { createCsrfOriginMiddleware } from './common/middleware/csrf-origin.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { ApiValidationPipe } from './common/pipes/api-validation.pipe';
import { validationExceptionFactory } from './common/validation-exception.factory';
import {
  API_GLOBAL_PREFIX,
  API_PREFIX_EXCLUDES,
  buildOpenApiDocument,
} from './common/openapi/openapi.builder';

async function bootstrap() {
  const fileLogger = new FileLoggerService();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: fileLogger,
    bodyParser: false,
  });

  // ADV-250: Trust reverse proxy headers (Nginx / Next.js) so req.ip reflects the real client IP for rate limiting
  app.set('trust proxy', 1);

  // Support ERP bulk JSON payloads (up to ~50k records) while protecting V8 memory / event loop
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ limit: '10mb', extended: true }));

  // Apply Helmet HTTP security headers
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // ADV-294: Assign/propagate sanitized X-Request-Id on every request
  app.use(requestIdMiddleware);

  const envService = app.get(EnvService);

  // --- Safeguard: Prevent Dev Mode in Production ---
  if (envService.deploymentTier === 'production' && !envService.isProduction) {
    Logger.error(
      'FATAL: Attempted to boot in development mode on a production deployment tier. Crashing to prevent security vulnerabilities.',
    );
    process.exit(1);
  }

  // Enable graceful shutdown hooks for SIGTERM / SIGINT signals
  app.enableShutdownHooks();

  app.setGlobalPrefix(API_GLOBAL_PREFIX, {
    exclude: API_PREFIX_EXCLUDES,
  });
  app.useGlobalFilters(new AllExceptionsFilter());

  // Clean empty strings out of the request body payload before any pipes/validation run
  const emptyStringMiddleware = new ConvertEmptyStringsToNullMiddleware();
  app.use(emptyStringMiddleware.use.bind(emptyStringMiddleware));

  app.useGlobalPipes(
    new ApiValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  if (envService.enableSwagger || envService.enableOpenapiJson) {
    const document = buildOpenApiDocument(app);
    if (envService.enableSwagger) {
      SwaggerModule.setup('api/docs', app, document);
    }
    if (envService.enableOpenapiJson || envService.enableSwagger) {
      const openapiAdapter = app.getHttpAdapter();
      openapiAdapter.get(
        '/api/openapi.json',
        (
          _req: unknown,
          res: {
            set: (k: string, v: string) => void;
            json: (data: unknown) => void;
          },
        ) => {
          res.set('Content-Type', 'application/json');
          res.json(document);
        },
      );
    }
  }

  // CORS: restrict to explicit origins (ADV-027 fix)
  const corsOrigins = envService.corsOrigins;
  app.enableCors({ origin: corsOrigins, credentials: true });

  // ADV-264 / ADV-298: CSRF Origin/Referer verification for cookie-authenticated state-changing requests
  app.use(createCsrfOriginMiddleware(corsOrigins));

  // Observability & metrics endpoint (outside /api prefix)
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get(
    '/metrics',
    (
      _req: unknown,
      res: {
        set: (k: string, v: string) => void;
        json: (data: unknown) => void;
      },
    ) => {
      res.set('Content-Type', 'application/json');
      res.json({
        telemetry: 'opentelemetry',
        status: 'ok',
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    },
  );

  const port = envService.port;
  await app.listen(port);
  Logger.log(`API running on http://localhost:${port}`, 'Bootstrap');
}
bootstrap().catch((err) => {
  Logger.error(err);
  process.exit(1);
});
