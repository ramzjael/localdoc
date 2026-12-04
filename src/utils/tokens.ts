import { countTokens } from 'gpt-tokenizer/encoding/cl100k_base';
import type { TokenStats } from '../parsers/types.ts';

/** Concrete offline BPE encoding imported individually to keep the bundle small. */
export const TOKEN_ENCODING = 'cl100k_base' as const;

const SAFE_ENCODE_OPTIONS = {
  disallowedSpecial: new Set<never>(),
};

/** Counts BPE tokens offline using cl100k_base without allocating full token ID arrays. */
export function countBpeTokens(text: string): number {
  if (!text) return 0;
  return countTokens(text, SAFE_ENCODE_OPTIONS);
}

/**
 * Computes raw vs clean Markdown token counts and percentage savings
 * following specs/ARCHITECTURE.md §6:
 *   savingsPercent = ((tokensRaw - tokensClean) / tokensRaw) * 100
 */
export function computeTokenStats(rawText: string, cleanMarkdown: string): TokenStats {
  const tokensRaw = countBpeTokens(rawText);
  const tokensClean = countBpeTokens(cleanMarkdown);
  const savingsPercent =
    tokensRaw > 0 ? ((tokensRaw - tokensClean) / tokensRaw) * 100 : 0;

  return {
    tokensRaw,
    tokensClean,
    savingsPercent,
    encoding: TOKEN_ENCODING,
  };
}
