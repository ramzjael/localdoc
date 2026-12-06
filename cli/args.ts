import { parseArgs } from 'node:util';

/** Process exit codes documented in `--help`, README.md and skill/SKILL.md. */
export const EXIT_CODES = {
  /** Markdown produced successfully. */
  ok: 0,
  /** The file could not be read or converted (corrupt, encrypted, I/O failure...). */
  conversionError: 1,
  /** Invalid arguments, missing input file or unsupported file type. */
  usageError: 2,
  /** The document was read but contains no extractable text (e.g. a scanned PDF). */
  noText: 3,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export type CliCommand =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'convert'; input: string; output: string | null; stats: boolean };

/** Error caused by invalid command-line usage (mapped to exit code 2). */
export class CliUsageError extends Error {
  override readonly name = 'CliUsageError';
}

export const HELP_TEXT = `localdoc - convert PDF and DOCX files to clean, token-efficient Markdown.
100% local and offline: no network requests, no telemetry.

Usage:
  localdoc <file.pdf|file.docx> [-o <output.md>] [--stats]
  localdoc --help
  localdoc --version

Arguments:
  <file>                 Path to a .pdf or .docx file.

Options:
  -o, --output <path>    Write Markdown to <path> instead of stdout.
                         Parent folders are created when missing.
  -s, --stats            Print token statistics (cl100k_base BPE: raw text vs.
                         clean Markdown, and % savings) to stderr.
  -h, --help             Show this help and exit.
  -v, --version          Print the version and exit.

Output:
  Markdown goes to stdout (or to --output); diagnostics, warnings and --stats
  always go to stderr, so stdout can be piped or redirected safely.

Exit codes:
  0  Success.
  1  Conversion failed (corrupt, encrypted or unreadable file).
  2  Usage error (bad arguments, missing file, unsupported type).
  3  No extractable text (e.g. scanned PDF without a text layer; OCR is not supported).

Examples:
  localdoc report.pdf > report.md
  localdoc notes.docx -o out/notes.md --stats
`;

/** Parses `process.argv.slice(2)` into a typed command, throwing CliUsageError on bad input. */
export function parseCliArgs(argv: readonly string[]): CliCommand {
  let parsed: ReturnType<typeof parseCliOptions>;
  try {
    parsed = parseCliOptions(argv);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new CliUsageError(message);
  }

  const { values, positionals } = parsed;

  if (values.help) return { kind: 'help' };
  if (values.version) return { kind: 'version' };

  if (positionals.length === 0) {
    throw new CliUsageError('Missing input file.');
  }
  if (positionals.length > 1) {
    throw new CliUsageError(
      `Expected exactly one input file, got ${positionals.length}: ${positionals.join(', ')}`,
    );
  }

  const input = positionals[0] ?? '';
  if (!input.trim()) {
    throw new CliUsageError('Input file path is empty.');
  }

  const output = values.output ?? null;
  if (output !== null && !output.trim()) {
    throw new CliUsageError('Output path given to --output is empty.');
  }

  return { kind: 'convert', input, output, stats: values.stats ?? false };
}

function parseCliOptions(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      output: { type: 'string', short: 'o' },
      stats: { type: 'boolean', short: 's' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
}
