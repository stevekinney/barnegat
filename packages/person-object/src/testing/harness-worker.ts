// A Worker for the person object's own tests. It stands in for the person router: the test says
// who the caller is in headers, which the real router never does, so this file is test-only.
import { Person, type PersonCaller } from '../person.ts';

type Bindings = { PEOPLE: DurableObjectNamespace<Person> };

export { Person };

export default {
  async fetch(request: Request, bindings: Bindings): Promise<Response> {
    const personId = request.headers.get('x-harness-person') ?? '';
    const caller: PersonCaller = {
      personId,
      scopes: (request.headers.get('x-harness-scopes') ?? '').split(' ').filter(Boolean),
      method: 'browser-session',
      requestId: request.headers.get('x-harness-request') ?? 'harness',
    };
    const object = request.headers.get('x-harness-object') ?? personId;
    const stub = bindings.PEOPLE.get(bindings.PEOPLE.idFromName(object));
    return stub.serve(request, caller);
  },
} satisfies ExportedHandler<Bindings>;
