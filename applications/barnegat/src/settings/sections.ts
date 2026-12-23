// The sections of Settings: every one there will be, and the ones that exist. Each has its own
// address, so a link can open it.

export type SectionName =
  | 'general'
  | 'lists'
  | 'review'
  | 'devices'
  | 'clients'
  | 'assistant'
  | 'agents'
  | 'data'
  | 'notifications';

export interface SettingsSection {
  readonly name: SectionName;
  readonly label: string;
}

/** Every section, in the order the tabs list them. */
export const EVERY_SECTION: readonly SettingsSection[] = [
  { name: 'general', label: 'General' },
  { name: 'lists', label: 'Contexts and areas' },
  { name: 'review', label: 'Weekly review' },
  { name: 'devices', label: 'Sign-in and devices' },
  { name: 'clients', label: 'Connected clients' },
  { name: 'assistant', label: 'Assistant' },
  { name: 'agents', label: 'Research agents' },
  { name: 'data', label: 'Data' },
  { name: 'notifications', label: 'Notifications' },
];

/** The sections that exist. The issue that builds a section adds it here, and its tab appears. */
export const SHIPPED_SECTIONS: ReadonlySet<SectionName> = new Set<SectionName>(['general']);

/** The section Settings opens at. */
export const FIRST_SECTION: SectionName = 'general';

export function sectionsFor(available: ReadonlySet<SectionName>): SettingsSection[] {
  return EVERY_SECTION.filter((section) => available.has(section.name));
}

export function sectionPath(name: SectionName): string {
  return `/settings/${name}`;
}

/** The section an address names, if it exists. */
export function shippedSection(name: string | undefined): SettingsSection | undefined {
  return sectionsFor(SHIPPED_SECTIONS).find((section) => section.name === name);
}
