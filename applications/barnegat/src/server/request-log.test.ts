import { describe, expect, test } from 'bun:test';

import { SLOW_REQUEST_MILLISECONDS, requestLogLine } from './request-log.ts';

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

  const marks: Array<[string, Partial<typeof entry>, 'info' | 'warn' | 'error', boolean]> = [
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
  ];

  test.each(marks)('marks %s', (_label, override, level, slow) => {
    const logged = requestLogLine({ ...entry, ...override });
    expect(logged.level).toBe(level);
    expect(JSON.parse(logged.line)).toMatchObject({ level, slow });
  });
});
