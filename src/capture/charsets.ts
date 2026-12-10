// Character sets for the one-time handwriting setup.

export interface CharSet {
  id: string;
  label: string;
  required: boolean;
  chars: string[];
  hint?: string;
}

const range = (a: string, b: string) =>
  Array.from({ length: b.charCodeAt(0) - a.charCodeAt(0) + 1 }, (_, i) => String.fromCharCode(a.charCodeAt(0) + i));

export const CHARSETS: CharSet[] = [
  { id: 'klein', label: 'Kleinbuchstaben', required: true, chars: range('a', 'z') },
  { id: 'gross', label: 'Großbuchstaben', required: true, chars: range('A', 'Z') },
  { id: 'umlaute', label: 'Umlaute & ß', required: true, chars: ['ä', 'ö', 'ü', 'Ä', 'Ö', 'Ü', 'ß'] },
  { id: 'zahlen', label: 'Zahlen', required: true, chars: range('0', '9') },
  {
    id: 'satz',
    label: 'Satzzeichen',
    required: true,
    chars: ['.', ',', ':', ';', '!', '?', '-', '(', ')', '"', "'", '/', '+', '=', '%', '&', '„', '“'],
    hint: 'Anführungszeichen unten („) und oben (“) wie in der Schule.',
  },
  {
    id: 'mathe',
    label: 'Mathe',
    required: false,
    chars: ['×', '·', '÷', '<', '>', '≤', '≥', '≠', '≈', '±', '∞', '√', '∫', '∑', '∏', '∂', '→', '⇒', '⇔', '°', '∈', '⊂', '∪', '∩', '∅', 'ℝ', 'ℕ', 'ℤ', '[', ']', '{', '}', '|', '^', '_', '*', '#', '@', '€'],
    hint: 'Für √ nur den Haken schreiben – der Strich darüber wird automatisch verlängert (kommt mit Phase 3).',
  },
  {
    id: 'griechisch',
    label: 'Griechisch',
    required: false,
    chars: ['α', 'β', 'γ', 'δ', 'ε', 'η', 'θ', 'λ', 'μ', 'π', 'ρ', 'σ', 'τ', 'φ', 'χ', 'ψ', 'ω', 'Γ', 'Δ', 'Θ', 'Λ', 'Π', 'Σ', 'Φ', 'Ψ', 'Ω'],
  },
  { id: 'chemie', label: 'Chemie & Physik', required: false, chars: ['⇌', '↑', '↓', '←', '↔', 'Å'] },
  {
    id: 'akzente',
    label: 'Akzente & Fremdsprachen',
    required: false,
    chars: ['´', '`', 'ˆ', '¨', '˜', '¸', '˚', 'ˇ', 'ç', 'ñ', 'œ', 'æ', 'ø', '¿', '¡'],
    hint: 'Akzente allein schreiben (z.B. nur den Strich von é): é, è, ê, ô … werden daraus zusammengesetzt.',
  },
];

export const ALL_CHARS = CHARSETS.flatMap((s) => s.chars);
