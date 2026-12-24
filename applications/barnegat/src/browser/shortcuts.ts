// The keys that open the palette: Command+K on an Apple device and Control+K elsewhere, from
// anywhere, and C and / wherever nobody is typing. The last two can be turned off, for somebody
// whose assistive technology sends single letters.
export interface PressedKey {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  /** A key held down repeats. Only the first press counts. */
  readonly repeat: boolean;
  /** Part of composing a character, such as an accent or a word in Japanese. */
  readonly isComposing: boolean;
}

export interface ShortcutConditions {
  /** Whether this device's shortcuts use Command. */
  readonly apple: boolean;
  /** Whether C and / are on. */
  readonly singleKeys: boolean;
  /** Whether the keyboard is somewhere that takes text. */
  readonly typing: boolean;
  /** Whether a dialog is open, which has its own keys. */
  readonly dialogOpen: boolean;
}

export function opensPalette(press: PressedKey, conditions: ShortcutConditions): boolean {
  const { altKey, ctrlKey, metaKey, shiftKey } = press;
  if (press.repeat || press.isComposing || altKey || conditions.dialogOpen) return false;
  const key = press.key.toLowerCase();
  if (metaKey || ctrlKey) {
    const only = conditions.apple ? metaKey && !ctrlKey : ctrlKey && !metaKey;
    return only && !shiftKey && key === 'k';
  }
  if (!conditions.singleKeys || conditions.typing) return false;
  // Some keyboards type / with Shift. Shift+C is a capital C, which nobody gave a meaning.
  return key === '/' || (key === 'c' && !shiftKey);
}

/** What `aria-keyshortcuts` says of the control the keys stand for. */
export function paletteKeyShortcuts({
  apple,
  singleKeys,
}: Pick<ShortcutConditions, 'apple' | 'singleKeys'>): string {
  return `${apple ? 'Meta' : 'Control'}+K${singleKeys ? ' C /' : ''}`;
}

/** The keys as the trigger draws them. */
export function paletteKeyCaps(apple: boolean): readonly string[] {
  return apple ? ['⌘', 'K'] : ['Ctrl', 'K'];
}

export function isApplePlatform(platform: string): boolean {
  return /^(mac|iphone|ipad|ipod)/i.test(platform);
}

const NOT_TEXT = 'button, checkbox, color, file, image, radio, range, reset, submit'
  .split(', ')
  .map((type) => `[type='${type}']`)
  .join(', ');

/** Whether typing on this element puts words in it, or picks something by its first letter. */
export function takesText(element: Element | null): boolean {
  return (
    element?.closest(
      `input:not(${NOT_TEXT}), textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='combobox'], [role='searchbox']`,
    ) != null
  );
}
