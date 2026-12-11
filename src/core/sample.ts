// A sample R script for previews, tokenized twice: with the Ace token types
// RStudio uses and with the TextMate scopes of Positron's R grammar.

export interface SampleToken {
  text: string;
  /**
   * Ace token type, e.g. "paren.keyword.operator". Function calls use the
   * types of RStudio's "Highlight R function calls" mode. A chain such as
   * "variable.parameter|identifier" means the first type the theme colors;
   * RStudio itself shows the last one.
   */
  ace: string;
  /** TextMate scopes, outermost first (without the root "source.r") */
  scopes: string[];
}

type Kind = keyof typeof KINDS;

const KINDS = {
  t: { ace: "text", scopes: [] },
  c: { ace: "comment", scopes: ["comment.line"] },
  rx: { ace: "comment", scopes: ["comment.line.roxygen"] },
  rt: { ace: "keyword", scopes: ["keyword.other"] },
  rp: { ace: "identifier.support.function", scopes: ["variable.parameter"] },
  k: { ace: "keyword", scopes: ["keyword"] },
  kf: { ace: "keyword", scopes: ["meta.function.definition", "keyword.other"] },
  kb: { ace: "keyword", scopes: ["keyword.other"] },
  id: { ace: "identifier", scopes: ["variable.object"] },
  fn: { ace: "identifier.support.function", scopes: ["meta.function-call", "entity.name.function"] },
  ns: { ace: "identifier.support.class", scopes: ["entity.name.namespace.r"] },
  arg: { ace: "variable.parameter|identifier", scopes: ["meta.bracket", "variable.parameter"] },
  par: { ace: "variable.parameter|identifier", scopes: ["meta.function.definition", "variable.parameter"] },
  op: { ace: "keyword.operator", scopes: ["keyword.operator"] },
  com: { ace: "punctuation.keyword.operator", scopes: ["keyword.operator"] },
  p: { ace: "paren.keyword.operator", scopes: ["meta.bracket"] },
  s: { ace: "string", scopes: ["string.quoted.double"] },
  n: { ace: "constant.numeric", scopes: ["constant.numeric"] },
  b: { ace: "constant.language", scopes: ["constant.language"] },
} satisfies Record<string, { ace: string; scopes: string[] }>;

// prettier-ignore
const LINES: [Kind, string][][] = [
  [["c", "# Summarise a numeric vector ----"]],
  [["kb", "library"], ["p", "("], ["id", "dplyr"], ["p", ")"]],
  [],
  [["rx", "#'"], ["c", " "], ["rt", "@param"], ["t", " "], ["rp", "x"], ["c", " A numeric vector"]],
  [["id", "describe"], ["t", " "], ["op", "<-"], ["t", " "], ["kf", "function"], ["p", "("], ["par", "x"], ["com", ","], ["t", " "], ["par", "na.rm"], ["t", " "], ["op", "="], ["t", " "], ["b", "TRUE"], ["p", ")"], ["t", " "], ["p", "{"]],
  [["t", "  "], ["k", "if"], ["t", " "], ["p", "("], ["fn", "is.null"], ["p", "("], ["id", "x"], ["p", ")"], ["p", ")"], ["t", " "], ["kb", "return"], ["p", "("], ["b", "NULL"], ["p", ")"]],
  [["t", "  "], ["id", "m"], ["t", " "], ["op", "<-"], ["t", " "], ["fn", "mean"], ["p", "("], ["id", "x"], ["com", ","], ["t", " "], ["arg", "na.rm"], ["t", " "], ["op", "="], ["t", " "], ["id", "na.rm"], ["p", ")"]],
  [["t", "  "], ["fn", "sprintf"], ["p", "("], ["s", "\"mean: %.2f (n = %d)\""], ["com", ","], ["t", " "], ["id", "m"], ["com", ","], ["t", " "], ["fn", "length"], ["p", "("], ["id", "x"], ["p", ")"], ["p", ")"]],
  [["p", "}"]],
  [],
  [["id", "mtcars"], ["t", " "], ["op", "|>"]],
  [["t", "  "], ["ns", "dplyr"], ["op", "::"], ["fn", "filter"], ["p", "("], ["id", "cyl"], ["t", " "], ["op", "=="], ["t", " "], ["n", "4L"], ["com", ","], ["t", " "], ["id", "mpg"], ["t", " "], ["op", ">"], ["t", " "], ["n", "25.5"], ["p", ")"], ["t", " "], ["op", "|>"]],
  [["t", "  "], ["fn", "summarise"], ["p", "("], ["arg", "avg"], ["t", " "], ["op", "="], ["t", " "], ["fn", "describe"], ["p", "("], ["id", "hp"], ["p", ")"], ["p", ")"]],
];

export const SAMPLE: SampleToken[][] = LINES.map((line) =>
  line.map(([kind, text]) => ({ text, ace: KINDS[kind].ace, scopes: ["source.r", ...KINDS[kind].scopes] })),
);

/** Line (0-based) shown as the cursor line in previews */
export const SAMPLE_ACTIVE_LINE = 6;
