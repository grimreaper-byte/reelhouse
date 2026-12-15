// The text boxes' words (ui/components/TypeBox.tsx).

/** What a box shows while nobody types in it: a password as dots, an empty box its example text. */
export function shownText(value: string, placeholder = '', secret = false): string {
  if (!value) return placeholder;
  return secret ? '•'.repeat(value.length) : value;
}

/** Vega's own setting for its keyboard (TextInput's auxOptions): its title. A comma would start another option. */
export function keyboardOptions(title: string): string {
  return `title:${title.replace(/[,:]+/g, ' ').replace(/\s+/g, ' ').trim()}`;
}
