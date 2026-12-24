import { describe, expect, test } from 'bun:test';

import { readCaptureIdAndPerson, writeCaptureIdAndPerson } from './capture-form.ts';

const captureId = '3f2b8c1d-5a7e-4f90-8b6d-1c2e3a4b5d6f';
const personId = '8d6a3c1e-6f0e-4c53-9d1b-0c4f3e2b7a10';

describe('the value the capture form sends for its id and its person', () => {
  test.each([personId, 'person_7', 'a:b', 'Zoë & co "x" <y>'])(
    'reads back both as they were written, for the person %p',
    (person) => {
      const written = writeCaptureIdAndPerson({ captureId, personId: person });
      expect(readCaptureIdAndPerson(written)).toEqual({ captureId, personId: person });
    },
  );

  test.each([
    ['nothing at all', null],
    ['no words', ''],
    ['an id with nobody', captureId],
    ['an id with an empty person', `${captureId}:`],
    ['a person with no id', `:${personId}`],
    ['a person alone', personId],
    ['an id that is not one', `capture-1:${personId}`],
    ['an id in capitals', `${captureId.toUpperCase()}:${personId}`],
    ['a space before the id', ` ${captureId}:${personId}`],
    ['a file', new File([`${captureId}:${personId}`], 'value.txt')],
  ])('reads nothing from %s', (_label, value) => {
    expect(readCaptureIdAndPerson(value)).toBeUndefined();
  });
});
