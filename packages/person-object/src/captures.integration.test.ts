// Runs the suite beside it inside workerd, where it can reach into a person object's storage.
import { runSuiteInWorkerd } from '@lostgradient/workerd-testing';

await runSuiteInWorkerd({
  suite: new URL('./captures.workerd-suite.ts', import.meta.url).pathname,
  durableObjects: { PEOPLE: { className: 'Person', useSQLite: true } },
  durableObjectClasses: {
    Person: new URL('./testing/switchable-person.ts', import.meta.url).pathname,
  },
  bindings: { PUBLIC_ORIGIN: 'https://tasks.example.test' },
});
