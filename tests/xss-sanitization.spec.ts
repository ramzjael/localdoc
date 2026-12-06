import { createMaliciousDocxPayload, createXssPdfPayload } from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

test.describe('Anti-XSS HTML & Markdown sanitization', () => {
  test('strips <script>, onerror, onload, javascript:, tracking images, and injected classes in rendered Markdown preview', async ({
    page,
    runtimeMonitor,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createXssPdfPayload('xss-vectors.pdf'));
    await expect(page.getByRole('region', { name: 'Token metrics' })).toBeVisible();

    await page
      .getByRole('group', { name: 'Markdown view mode' })
      .getByRole('button', { name: 'Preview' })
      .click();

    const preview = page.locator('.markdown-preview');
    await expect(preview).toContainText('Security Audit Payload Document');

    const audit = await preview.evaluate((root) => {
      const dangerousTags = root.querySelectorAll(
        'script, style, svg, img, iframe, object, embed, form, input, math, link, meta, base',
      ).length;
      const dangerousAttrs = Array.from(root.querySelectorAll('*')).filter((el) =>
        Array.from(el.attributes).some(
          (attr) =>
            attr.name.toLowerCase().startsWith('on') ||
            attr.name.toLowerCase() === 'style' ||
            attr.name.toLowerCase() === 'srcset',
        ),
      ).length;
      const unsafeLinks = Array.from(root.querySelectorAll('a')).filter((a) => {
        const href = (a.getAttribute('href') ?? '').trim().toLowerCase();
        return href.startsWith('javascript:') || href.startsWith('data:') || href.startsWith('vbscript:');
      }).length;
      const spoofedOverlayNodes = root.querySelectorAll('.fixed, .inset-0, .z-50').length;
      const safeLink = root.querySelector('a[href="https://example.org/spec"]');
      return {
        xssTriggered: Boolean(window.__xssTriggered),
        dangerousTags,
        dangerousAttrs,
        unsafeLinks,
        spoofedOverlayNodes,
        safeLinkRel: safeLink?.getAttribute('rel') ?? null,
        safeLinkTarget: safeLink?.getAttribute('target') ?? null,
      };
    });

    expect(audit.xssTriggered).toBe(false);
    expect(audit.dangerousTags).toBe(0);
    expect(audit.dangerousAttrs).toBe(0);
    expect(audit.unsafeLinks).toBe(0);
    expect(audit.spoofedOverlayNodes).toBe(0);
    expect(audit.safeLinkRel).toBe('noopener noreferrer');
    expect(audit.safeLinkTarget).toBe('_blank');

    await runtimeMonitor.assertClean();
  });

  test('neutralizes malicious javascript: and data: hyperlinks in DOCX preview and Markdown preview', async ({
    page,
    runtimeMonitor,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createMaliciousDocxPayload('malicious-links.docx'));

    const docxPreview = page.getByRole('article', { name: 'DOCX document preview' });
    await expect(docxPreview).toContainText('Untrusted DOCX Payload');

    await page
      .getByRole('group', { name: 'Markdown view mode' })
      .getByRole('button', { name: 'Preview' })
      .click();

    const checkResult = await page.evaluate(() => {
      const previews = Array.from(document.querySelectorAll('.markdown-preview'));
      const unsafeHrefs: string[] = [];
      let scriptsOrImages = 0;

      for (const root of previews) {
        scriptsOrImages += root.querySelectorAll('script, iframe, svg, img').length;
        for (const anchor of Array.from(root.querySelectorAll('a'))) {
          const href = anchor.getAttribute('href');
          if (href && !/^https:\/\/example\.org\/safe-reference$/i.test(href)) {
            unsafeHrefs.push(href);
          }
        }
      }

      const jsAnchorInDocx = Array.from(document.querySelectorAll('.docx-preview a')).find((a) =>
        (a.textContent ?? '').includes('Unsafe JavaScript Link'),
      );
      const safeAnchorInDocx = Array.from(document.querySelectorAll('.docx-preview a')).find((a) =>
        (a.textContent ?? '').includes('Safe External Link'),
      );

      return {
        xssTriggered: Boolean(window.__xssTriggered),
        scriptsOrImages,
        unsafeHrefs,
        jsAnchorHasHref: jsAnchorInDocx?.hasAttribute('href') ?? false,
        safeAnchorRel: safeAnchorInDocx?.getAttribute('rel') ?? null,
      };
    });

    expect(checkResult.xssTriggered).toBe(false);
    expect(checkResult.scriptsOrImages).toBe(0);
    expect(checkResult.unsafeHrefs).toEqual([]);
    expect(checkResult.jsAnchorHasHref).toBe(false);
    expect(checkResult.safeAnchorRel).toBe('noopener noreferrer');

    await runtimeMonitor.assertClean();
  });
});
