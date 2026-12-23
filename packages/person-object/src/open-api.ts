/**
 * Describes the catalog's REST routes for the OpenAPI document.
 *
 * Backchannel's document covers the routes Backchannel serves. The REST routes are mounted here,
 * so they are described here, from the same catalog entries that serve them.
 *
 * @module open-api
 */

import { REST_FAULTS, requiredScope, type UnaryEntry } from '@barnegat/protocol';
import type { FaultCode } from '@lostgradient/backchannel';
import { z } from 'zod';

type JsonSchema = Record<string, unknown>;

/** The faults any operation can answer with, whatever it declares. */
const UNIVERSAL_FAULTS: readonly FaultCode[] = ['InvalidParams', 'Unauthorized', 'Forbidden'];

const errorSchema: JsonSchema = {
  type: 'object',
  required: ['error'],
  properties: {
    error: { type: 'string' },
    reason: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        required: ['path', 'message'],
        properties: { path: { type: 'string' }, message: { type: 'string' } },
      },
    },
  },
};

/** The parts of an object's JSON Schema that say what its fields are. */
const objectSchema = z.object({
  properties: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  required: z.array(z.string()).optional(),
});

function jsonSchemaOf(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io, reused: 'inline' });
  return rest;
}

function operationId(name: string): string {
  return name.replace(/\.([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}

function pathItem(entry: UnaryEntry): JsonSchema {
  const input = objectSchema.parse(jsonSchemaOf(entry.input, 'input'));
  const properties = input.properties ?? {};
  const required = new Set(input.required);
  const sources = Object.entries(entry.rest.sources);

  const parameters = sources
    .filter(([, source]) => source.in !== 'body')
    .map(([field, source]) => ({
      name: source.name,
      in: source.in,
      required: source.in === 'path' || required.has(field),
      schema: properties[field] ?? {},
    }));

  const bodyFields = sources.filter(([, source]) => source.in === 'body');
  const requestBody =
    bodyFields.length === 0
      ? undefined
      : {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: Object.fromEntries(
                  bodyFields.map(([field, source]) => [source.name, properties[field] ?? {}]),
                ),
                required: bodyFields
                  .filter(([field]) => required.has(field))
                  .map(([, source]) => source.name),
              },
            },
          },
        };

  const faults = [...new Set([...UNIVERSAL_FAULTS, ...entry.faults])];
  const responses: Record<string, JsonSchema> = {
    '200': {
      description: 'The result.',
      content: { 'application/json': { schema: jsonSchemaOf(entry.output, 'output') } },
    },
  };
  for (const fault of faults) {
    const { status, error } = REST_FAULTS[fault];
    const known = responses[String(status)];
    responses[String(status)] = {
      description: known ? `${String(known['description'])} or ${error}` : error,
      content: { 'application/json': { schema: errorSchema } },
    };
  }

  return {
    operationId: operationId(entry.name),
    summary: entry.summary,
    description: entry.description,
    tags: [entry.name.split('.')[0]],
    'x-operation-name': entry.name,
    'x-required-scope': requiredScope(entry.permission),
    ...(parameters.length === 0 ? {} : { parameters }),
    ...(requestBody === undefined ? {} : { requestBody }),
    responses,
  };
}

/** OpenAPI path items for the REST route of every entry, keyed by path and then by method. */
export function openApiPaths(entries: readonly UnaryEntry[]): Record<string, JsonSchema> {
  const paths: Record<string, JsonSchema> = {};
  for (const entry of entries) {
    const path = entry.rest.path.replace(/:([A-Za-z]+)/g, '{$1}');
    paths[path] = { ...paths[path], [entry.rest.method.toLowerCase()]: pathItem(entry) };
  }
  return paths;
}
