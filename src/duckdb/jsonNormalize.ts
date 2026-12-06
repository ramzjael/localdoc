const COMMON_ARRAY_KEYS = ['data', 'rows', 'items', 'records', 'results', 'values'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isColumnarJsonObject(obj: Record<string, unknown>): boolean {
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  let expectedLen: number | null = null;
  for (const key of keys) {
    const val = obj[key];
    if (!Array.isArray(val)) return false;
    if (expectedLen === null) {
      expectedLen = val.length;
    } else if (val.length !== expectedLen) {
      return false;
    }
    // If elements are nested plain objects, this is a wrapped row collection (`{ data: [{...}] }`),
    // not a columnar scalar array dictionary (`{ colA: [1, 2], colB: ["x", "y"] }`).
    if (val.length > 0 && isRecord(val[0]) && keys.length === 1) {
      return false;
    }
  }
  return true;
}

export interface NormalizedJsonBuffer {
  bytes: Uint8Array;
  isColumnar: boolean;
}

/**
 * Normalizes NDJSON / JSON Lines (`{...}\n{...}`), wrapped API payloads (`{ data: [...] }`),
 * columnar objects (`{ colA: [...], colB: [...] }`), or single JSON objects (`{...}`)
 * into a UTF-8 buffer accepted directly by DuckDB-WASM's built-in `insertJSONFromPath`.
 */
export function normalizeJsonTextForDuckDb(rawText: string): NormalizedJsonBuffer {
  const trimmed = rawText.replace(/^\ufeff/, '').trim();
  if (!trimmed) {
    throw new Error('The JSON file is empty');
  }

  const encoder = new TextEncoder();

  // Fast path: standard JSON array `[ ... ]`
  if (trimmed.startsWith('[')) {
    JSON.parse(trimmed);
    return { bytes: encoder.encode(trimmed), isColumnar: false };
  }

  // Try parsing as a single JSON document first
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return { bytes: encoder.encode(JSON.stringify(parsed)), isColumnar: false };
    }
    if (isRecord(parsed)) {
      if (isColumnarJsonObject(parsed)) {
        return { bytes: encoder.encode(trimmed), isColumnar: true };
      }

      // Check well-known collection wrapper keys (`data`, `items`, `results`, etc.)
      for (const candidateKey of COMMON_ARRAY_KEYS) {
        const candidate = parsed[candidateKey];
        if (Array.isArray(candidate)) {
          return { bytes: encoder.encode(JSON.stringify(candidate)), isColumnar: false };
        }
      }

      // If exactly one top-level property is an array, unwrap it as the row collection
      const arrayEntries = Object.values(parsed).filter(Array.isArray);
      if (arrayEntries.length === 1 && arrayEntries[0]) {
        return { bytes: encoder.encode(JSON.stringify(arrayEntries[0])), isColumnar: false };
      }

      // Single flat JSON object -> 1-row array
      return { bytes: encoder.encode(JSON.stringify([parsed])), isColumnar: false };
    }

    throw new Error('JSON root value must be an array or an object');
  } catch (parseErr) {
    // Fallback: Newline-Delimited JSON (NDJSON / JSON Lines)
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length >= 2) {
      const parsedLines: unknown[] = [];
      let allValid = true;
      for (const line of lines) {
        try {
          parsedLines.push(JSON.parse(line));
        } catch {
          allValid = false;
          break;
        }
      }
      if (allValid) {
        return { bytes: encoder.encode(JSON.stringify(parsedLines)), isColumnar: false };
      }
    }

    throw new Error(
      parseErr instanceof Error ? `Invalid JSON file: ${parseErr.message}` : 'Invalid JSON file',
    );
  }
}
