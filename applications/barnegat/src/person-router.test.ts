import { describe, expect, test } from 'bun:test';
import type { PersonCaller } from '@barnegat/person-object';
import { CLIENT_SCOPES, SESSION_SCOPE } from '@barnegat/protocol';

import { callerOf, createPersonRouter } from './person-router.ts';
import type { Session } from './server/session.ts';

const ada: Session = {
  personId: '5b0a2d4e-9a55-4c0b-8d0e-0c1f2a3b4c5d',
  displayName: 'Ada',
  method: 'browser-session',
};

/** A stand-in namespace that records which object was picked and what it was told. */
function people() {
  const named: string[] = [];
  const served: Array<{ object: string; request: Request; caller: PersonCaller }> = [];
  const namespace = {
    idFromName(name: string) {
      named.push(name);
      return { name };
    },
    get(id: { name: string }) {
      return {
        serve(request: Request, caller: PersonCaller) {
          served.push({ object: id.name, request, caller });
          return Promise.resolve(new Response('served'));
        },
      };
    },
  };
  return { named, served, namespace };
}

describe('the person router', () => {
  test("picks the object named by the session's person, and calls it by RPC", async () => {
    const { named, served, namespace } = people();
    const request = new Request('https://tasks.example.test/v1/inbox');
    const response = await createPersonRouter(namespace)(ada, request, 'request-1');

    expect(await response.text()).toBe('served');
    expect(named).toEqual([ada.personId]);
    expect(served).toHaveLength(1);
    expect(served[0]?.object).toBe(ada.personId);
    expect(served[0]?.request).toBe(request);
    expect(served[0]?.caller).toEqual({
      personId: ada.personId,
      scopes: [...CLIENT_SCOPES, SESSION_SCOPE],
      method: 'browser-session',
      requestId: 'request-1',
    });
  });

  test.each([
    [
      'a header',
      new Request('https://tasks.example.test/v1/inbox', {
        headers: { 'x-person-id': 'someone-else' },
      }),
    ],
    ['the address', new Request('https://tasks.example.test/v1/inbox?personId=someone-else')],
    ['the path', new Request('https://tasks.example.test/v1/people/someone-else/inbox')],
  ])('never takes the person from %s', async (_label, request) => {
    const { named, served, namespace } = people();
    await createPersonRouter(namespace)(ada, request, 'request-2');
    expect(named).toEqual([ada.personId]);
    expect(served[0]?.caller.personId).toBe(ada.personId);
  });

  test('tells the object who is calling in the same words each time', () => {
    expect(callerOf(ada, 'request-3')).toEqual(callerOf(ada, 'request-3'));
    expect(callerOf(ada, 'request-3').scopes).not.toBe(callerOf(ada, 'request-3').scopes);
  });
});
