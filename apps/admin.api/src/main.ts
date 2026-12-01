/**
 * This is not a production server yet!
 * This is only a minimal backend to get started.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { MongoConnection } from '@dead-lines-inc/backend.providers';

import { buildConfiguration } from './Configuration';
import { AppModule } from './app/app.module';
import type { DatabaseState } from './app/health/liveness';
import { liveness } from './app/health/liveness';

const CONFIG_ARG_PREFIX = '--config=';

// The parts of the Express response the liveness routes touch. Typed
// structurally so the app doesn't need express/@types/express directly.
interface HttpResponseLike {
  status(code: number): { json(body: unknown): unknown };
}

// The release packer puts the content configuration next to main.js, so a
// container starts with no mounted files; --config and CONFIG_PATH override it.
const CONFIG_PATH_DEFAULT = path.join(__dirname, 'configuration.json');

function resolveConfigPath(): string {
  const arg = process.argv.find((value) => value.startsWith(CONFIG_ARG_PREFIX));
  return arg?.slice(CONFIG_ARG_PREFIX.length) || process.env['CONFIG_PATH'] || CONFIG_PATH_DEFAULT;
}

function loadConfiguration(configPath: string) {
  const raw = fs.readFileSync(configPath, 'utf-8');
  return buildConfiguration(JSON.parse(raw), process.env);
}

async function bootstrap() {
  const configuration = loadConfiguration(resolveConfigPath());

  const app = await NestFactory.create(AppModule.forRoot(configuration));
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  // Lets the app close its database connection when stopped.
  app.enableShutdownHooks();
  // The panel may live on another origin than the API (its own static host),
  // so the browser needs the CORS headers. Omit CORS_ALLOWED_ORIGINS to allow
  // any origin — fine for local dev and for a panel behind the same proxy.
  app.enableCors({ origin: configuration.cors?.allowedOrigins ?? true });

  // The API lives under /api, but platforms probe liveness on "/" (or
  // "/health") and a 404 there is indistinguishable from a dead process.
  const httpServer = app.getHttpAdapter().getInstance();
  const connection = app.get(MongoConnection, { strict: false });
  const databaseState = (): DatabaseState =>
    connection.isConnected() ? 'connected' : 'disconnected';
  const answerLiveness = (_request: unknown, response: HttpResponseLike): void => {
    response.status(200).json(liveness(databaseState()));
  };
  httpServer.get('/', answerLiveness);
  httpServer.get('/health', answerLiveness);

  const port = process.env['PORT'] || 3000;
  await app.listen(port);
  Logger.log(
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`,
  );
}

bootstrap();
