import { test as base, expect, type Page } from '@playwright/test';
import type { FileUploadPayload } from './fixtures';

export interface RecordedCspViolation {
  blockedURI: string;
  violatedDirective: string;
  effectiveDirective: string;
  sourceFile: string;
  lineNumber: number;
}

declare global {
  interface Window {
    __cspViolations?: RecordedCspViolation[];
    __xssTriggered?: boolean;
  }
}

export interface RuntimeMonitor {
  readonly externalRequests: readonly string[];
  readonly allHttpRequests: readonly string[];
  readonly consoleErrors: readonly string[];
  readonly pageErrors: readonly string[];
  assertClean: () => Promise<void>;
}

function isAllowedLocalUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl === 'about:blank') {
    return true;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:') {
      return false;
    }
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export const test = base.extend<{ runtimeMonitor: RuntimeMonitor }>({
  runtimeMonitor: [
    async ({ context, page }, use) => {
      const externalRequests: string[] = [];
      const allHttpRequests: string[] = [];
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];

      await context.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => {
          window.__cspViolations?.push({
            blockedURI: event.blockedURI,
            violatedDirective: event.violatedDirective,
            effectiveDirective: event.effectiveDirective,
            sourceFile: event.sourceFile,
            lineNumber: event.lineNumber,
          });
        });
      });

      await context.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (!isAllowedLocalUrl(reqUrl)) {
          externalRequests.push(reqUrl);
          await route.abort('blockedbyclient');
          return;
        }
        await route.continue();
      });

      context.on('request', (request) => {
        const url = request.url();
        if (url.startsWith('http:') || url.startsWith('https:')) {
          allHttpRequests.push(url);
        }
        if (!isAllowedLocalUrl(url) && !externalRequests.includes(url)) {
          externalRequests.push(url);
        }
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      page.on('pageerror', (err) => {
        pageErrors.push(err.stack ?? err.message);
      });

      const assertClean = async (): Promise<void> => {
        expect(externalRequests, 'Expected zero network requests outside 127.0.0.1/localhost').toEqual(
          [],
        );
        expect(pageErrors, 'Expected zero uncaught page errors').toEqual([]);
        expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);

        if (!page.isClosed() && page.url().startsWith('http://')) {
          const domReport = await page.evaluate(() => {
            const cspViolations = window.__cspViolations ?? [];
            const inlineStyleNodes = Array.from(document.querySelectorAll('[style]')).map((el) =>
              el.outerHTML.slice(0, 140),
            );
            return { cspViolations, inlineStyleNodes };
          });

          expect(domReport.cspViolations, 'Expected zero CSP securitypolicyviolation events').toEqual(
            [],
          );
          expect(domReport.inlineStyleNodes, 'Expected zero inline style attributes in DOM').toEqual(
            [],
          );
        }
      };

      await use({
        externalRequests,
        allHttpRequests,
        consoleErrors,
        pageErrors,
        assertClean,
      });

      await assertClean();
    },
    { auto: true },
  ],
});

export { expect };

/** Uploads an in-memory fixture file through the active file input (`DropZone` or `Switch active file`). */
export async function selectFixtureFile(page: Page, payload: FileUploadPayload): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles({
    name: payload.name,
    mimeType: payload.mimeType,
    buffer: payload.buffer,
  });
}
