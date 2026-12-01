import * as z from "zod/v4";

import * as providers from '@dead-lines-inc/backend.providers';

const contentSchema = z.object({
  dependencies: z.object({
    boardProvider: providers.mongoProviderOptionsSchema,
    mongo: providers.mongoConnectionOptionsSchema
  })
});

// The configuration as the app uses it: the file's content plus what the
// environment adds to it.
export const configurationSchema = contentSchema.extend({
  cors: z.object({
    allowedOrigins: z.array(z.string())
  }).optional()
});
export type Configuration = z.infer<typeof configurationSchema>;

// Secrets never go to the configuration file (it may be committed, and is
// mounted into the container as it is): they come from the environment only.
export const environmentSchema = z.object({
  // With the login and password: "mongodb://user:password@host:27017/?authSource=admin".
  MONGO_URI: z.string().min(1),
  // Allowed CORS origins for the admin panel, comma-separated
  // ("https://a.example,https://b.example"). Omit to allow any origin, which is
  // fine while the panel is served from the same origin or from localhost, but
  // should be set explicitly when the panel has its own domain.
  CORS_ALLOWED_ORIGINS: z.string().optional(),
});

// The file is the configuration without the secrets — and must not have them:
// a secret left there is an error, not silently ignored.
const configurationFileSchema = contentSchema.extend({
  dependencies: contentSchema.shape.dependencies.extend({
    mongo: z.strictObject(providers.mongoConnectionOptionsSchema.omit({ uri: true }).shape),
  }),
});

// Omitted, empty or only commas mean "no restriction": that is what a panel
// served from the same origin needs, and what the local dev proxy relies on.
function parseAllowedOrigins(origins: string | undefined): string[] | undefined {
  const list = origins
    ?.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return list?.length ? list : undefined;
}

export function buildConfiguration(file: unknown, environment: NodeJS.ProcessEnv): Configuration {
  const fromFile = configurationFileSchema.parse(file);
  const secrets = environmentSchema.parse(environment);
  const allowedOrigins = parseAllowedOrigins(secrets.CORS_ALLOWED_ORIGINS);
  return configurationSchema.parse({
    ...fromFile,
    dependencies: {
      ...fromFile.dependencies,
      mongo: { ...fromFile.dependencies.mongo, uri: secrets.MONGO_URI },
    },
    cors: allowedOrigins ? { allowedOrigins } : undefined,
  });
}
