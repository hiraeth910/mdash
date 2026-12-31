// A closing bracket ends an amount, so what follows it goes on a new line. Punctuation between the
// bracket and the next item is dropped.
export const BRACKET_END = /\)[ \t,.;:\-]*(?=[^\s),.;:\-])/g;
export const breakAfterBrackets = (text: string) => text.replace(BRACKET_END, ")\n");
