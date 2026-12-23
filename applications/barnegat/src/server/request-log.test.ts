import { describe, expect, spyOn, test } from 'bun:test';
import { SERVER_FAULT_HEADER } from '@barnegat/protocol';
import { z } from 'zod';

import {
  REQUEST_ID_HEADER,
  SLOW_REQUEST_MILLISECONDS,
  answerLogged,
  requestLogLine,
} from './request-log.ts';

const entry = {
  requestId: '0b0e7c5e-6c56-4d8f-9a53-3f8f1c0f7a11',
  method: 'GET',
  path: '/inbox',
  status: 200,
  durationMilliseconds: 12,
};

describe('requestLogLine', () => {
  test('is one JSON line that carries the request id', () => {
    const { level, line } = requestLogLine(entry);
    expect(level).toBe('info');
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ message: 'request', level: 'info', slow: false, ...entry });
  });

  const marks: Array<
    [string, Partial<typeof entry> & { fault?: string }, 'info' | 'warn' | 'error', boolean]
  > = [
    ['a fast success', { status: 200, durationMilliseconds: 5 }, 'info', false],
    ['a refusal', { status: 404, durationMilliseconds: 5 }, 'info', false],
    [
      'a request at the slow mark',
      { durationMilliseconds: SLOW_REQUEST_MILLISECONDS },
      'warn',
      true,
    ],
    ['a slow request', { durationMilliseconds: 4200 }, 'warn', true],
    ['a failure', { status: 500 }, 'error', false],
    ['a slow failure', { status: 503, durationMilliseconds: 4200 }, 'error', true],
    // JSON-RPC answers 200 whatever happened, so the fault is what says the request failed.
    ['a fault inside a 200', { status: 200, fault: 'EngineFailure' }, 'error', false],
  ];

  test.each(marks)('marks %s', (_label, override, level, slow) => {
    const logged = requestLogLine({ ...entry, ...override });
    expect(logged.level).toBe(level);
    expect(JSON.parse(logged.line)).toMatchObject({ level, slow });
  });
});

describe('answerLogged', () => {
  const request = {
    requestId: entry.requestId,
    method: 'POST',
    path: '/api/jsonrpc',
    durationMilliseconds: 12,
  };
  const lineSchema = z.record(z.string(), z.unknown());

  /** What `answerLogged` sends for `response`, and the one line it writes at each level. */
  function answered(response: Response) {
    const written: Array<{ level: string; line: Record<string, unknown> }> = [];
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      spyOn(console, level).mockImplementation((line: unknown) => {
        written.push({ level, line: lineSchema.parse(JSON.parse(String(line))) });
      }),
    );
    try {
      return { sent: answerLogged(response, request), written };
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  }

  test('logs a 200 that carries a server fault as an error, and takes the mark off the answer', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32603 } });
    const { sent, written } = answered(
      new Response(body, { status: 200, headers: { [SERVER_FAULT_HEADER]: 'EngineFailure' } }),
    );
    expect(written).toEqual([
      {
        level: 'error',
        line: {
          message: 'request',
          level: 'error',
          slow: false,
          ...request,
          status: 200,
          fault: 'EngineFailure',
        },
      },
    ]);
    // The mark is between the person's object and the Worker. No client sees it.
    expect(sent.headers.has(SERVER_FAULT_HEADER)).toBe(false);
    expect(sent.headers.get(REQUEST_ID_HEADER)).toBe(request.requestId);
    expect(sent.status).toBe(200);
    expect(await sent.text()).toBe(body);
  });

  test('logs an answer with no mark by its status alone', () => {
    const { sent, written } = answered(new Response('{}', { status: 200 }));
    expect(written).toEqual([
      {
        level: 'info',
        line: { message: 'request', level: 'info', slow: false, ...request, status: 200 },
      },
    ]);
    expect(sent.headers.get(REQUEST_ID_HEADER)).toBe(request.requestId);
  });

  test('answers a response whose headers cannot be changed', () => {
    const { sent } = answered(Response.redirect('https://tasks.example.test/', 303));
    expect(sent.status).toBe(303);
    expect(sent.headers.get(REQUEST_ID_HEADER)).toBe(request.requestId);
  });
});
