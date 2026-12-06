const FORBIDDEN_LEADING_KEYWORD_RE =
  /^(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|ATTACH|DETACH|COPY|EXPORT|IMPORT|CALL|INSTALL|LOAD|SET|RESET|VACUUM|CHECKPOINT)\b/i;

function stripLeadingSqlComments(sql: string): string {
  let rest = sql.trimStart();
  while (rest.length > 0) {
    if (rest.startsWith('--')) {
      const nl = rest.indexOf('\n');
      rest = nl === -1 ? '' : rest.slice(nl + 1).trimStart();
      continue;
    }
    if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2);
      rest = end === -1 ? '' : rest.slice(end + 2).trimStart();
      continue;
    }
    break;
  }
  return rest;
}

/**
 * Validates that a SQL query entered in the Data Mode console is non-empty and strictly read-only
 * (PRD §5: Data Mode is read-only; external extension loading via INSTALL/LOAD is also blocked).
 */
export function validateReadOnlySql(rawSql: string): string {
  const cleaned = stripLeadingSqlComments(rawSql).trim();
  if (!cleaned) {
    throw new Error('Enter a SQL query to run (for example: SELECT * FROM data LIMIT 25).');
  }

  const withoutTrailingSemicolons = cleaned.replace(/;+\s*$/, '').trim();
  if (!withoutTrailingSemicolons) {
    throw new Error('Enter a SQL query before the semicolon.');
  }

  if (FORBIDDEN_LEADING_KEYWORD_RE.test(withoutTrailingSemicolons)) {
    throw new Error(
      'Data mode is read-only and offline. Use SELECT, WITH, SUMMARIZE, DESCRIBE, SHOW, or EXPLAIN on table "data".',
    );
  }

  return withoutTrailingSemicolons;
}

/** Formats raw DuckDB-WASM exception messages into concise, readable UI error strings. */
export function formatDuckDbError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
