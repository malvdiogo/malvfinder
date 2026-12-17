import { EventEmitter } from 'node:events';
import { chromium, type Browser, type Page } from 'playwright';
import type { ScrapeProgressEvent } from '../src/types.ts';
import { updateSearchStatus, updateSearchTotal, upsertLead } from './db.ts';

interface ActiveJob {
  userId: number;
  searchId: number;
  abortController: AbortController;
  emitter: EventEmitter;
  lastEvent: ScrapeProgressEvent | null;
}

const activeJobs = new Map<number, ActiveJob>();

function sanitizeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getActiveJob(searchId: number): ActiveJob | undefined {
  return activeJobs.get(searchId);
}

export function countRunningJobs(userId?: number): number {
  return [...activeJobs.values()].filter(
    (j) =>
      (userId === undefined || j.userId === userId) &&
      !['completed', 'failed', 'cancelled'].includes(j.lastEvent?.type ?? '')
  ).length;
}

export function cancelScrapeJob(searchId: number): boolean {
  const job = activeJobs.get(searchId);
  if (!job) return false;
  job.abortController.abort();
  return true;
}

function emitProgress(job: ActiveJob, event: ScrapeProgressEvent): void {
  job.lastEvent = event;
  job.emitter.emit('progress', event);
}

async function dismissConsentIfPresent(page: Page): Promise<void> {
  const consentSelectors = [
    'button:has-text("Aceitar tudo")',
    'button:has-text("Accept all")',
    'button:has-text("Rejeitar tudo")',
    'button:has-text("Reject all")',
    'form[action*="consent"] button[jsname]',
  ];

  for (const selector of consentSelectors) {
    try {
      const btn = page.locator(selector).first();
      if (await btn.isVisible({ timeout: 1000 })) {
        await btn.click({ timeout: 2500 });
        await page.waitForTimeout(1000);
        return;
      }
    } catch {
      // Ignore if selector is absent
    }
  }
}

function cleanLabel(text: string | null | undefined, prefixes: string[]): string | null {
  if (!text) return null;
  let cleaned = text.trim();
  for (const prefix of prefixes) {
    if (cleaned.toLowerCase().startsWith(prefix.toLowerCase())) {
      cleaned = cleaned.slice(prefix.length).trim();
    }
  }
  return cleaned || null;
}

async function extractPlaceDetails(page: Page, fallbackUrl: string | null) {
  const details = await page.evaluate(() => {
    const nameEl = document.querySelector('h1.DUwDvf');
    const name = nameEl && nameEl.textContent ? nameEl.textContent.trim() : '';

    const catEl = document.querySelector('button.DkEaL');
    const category = catEl && catEl.textContent ? catEl.textContent.trim() : null;

    const addressBtn = document.querySelector('button[data-item-id="address"]');
    const addressNode = addressBtn ? addressBtn.querySelector('.Io6YTe') : null;
    const addressText =
      addressNode && addressNode.textContent ? addressNode.textContent.trim() : null;
    const addressAria = addressBtn ? addressBtn.getAttribute('aria-label') : null;

    const phoneBtn = document.querySelector('button[data-item-id^="phone:tel:"]');
    const phoneNode = phoneBtn ? phoneBtn.querySelector('.Io6YTe') : null;
    const phoneText =
      phoneNode && phoneNode.textContent ? phoneNode.textContent.trim() : null;
    const phoneAria = phoneBtn ? phoneBtn.getAttribute('aria-label') : null;
    const dataItemId = phoneBtn ? phoneBtn.getAttribute('data-item-id') || '' : '';

    const authEl = document.querySelector('a[data-item-id="authority"]');
    const websiteHref = authEl ? authEl.getAttribute('href') : null;

    const ratingEl = document.querySelector('div.F7nice span[aria-hidden="true"]');
    const ratingText = ratingEl && ratingEl.textContent ? ratingEl.textContent.trim() : null;

    const reviewsEl = document.querySelector(
      'div.F7nice span[aria-label*="avalia"], div.F7nice span[aria-label*="review"]'
    );
    const reviewsLabel = reviewsEl ? reviewsEl.getAttribute('aria-label') || '' : '';

    return {
      name,
      category,
      addressText,
      addressAria,
      phoneText,
      phoneAria,
      dataItemId,
      websiteHref,
      ratingText,
      reviewsLabel,
    };
  });

  const address =
    details.addressText ||
    cleanLabel(details.addressAria, ['Endereço:', 'Address:']) ||
    null;

  const phoneFromId = details.dataItemId.startsWith('phone:tel:')
    ? details.dataItemId.replace('phone:tel:', '').trim()
    : null;

  const phone =
    details.phoneText ||
    cleanLabel(details.phoneAria, ['Telefone:', 'Phone:']) ||
    phoneFromId ||
    null;

  const rating = details.ratingText
    ? Number.parseFloat(details.ratingText.replace(',', '.'))
    : null;
  const digitsOnly = details.reviewsLabel.replace(/[^\d]/g, '');
  const reviewsCount = digitsOnly ? Number.parseInt(digitsOnly, 10) : null;

  return {
    name: details.name,
    category: details.category,
    address,
    phone,
    website: sanitizeHttpUrl(details.websiteHref ? details.websiteHref.trim() : null),
    mapsUrl: sanitizeHttpUrl(fallbackUrl) || sanitizeHttpUrl(page.url()),
    rating: rating !== null && Number.isFinite(rating) ? rating : null,
    reviewsCount: reviewsCount !== null && Number.isFinite(reviewsCount) ? reviewsCount : null,
  };
}

export function startScrapeJob(
  userId: number,
  searchId: number,
  query: string,
  location: string | null,
  maxResults: number
): ActiveJob {
  const abortController = new AbortController();
  const emitter = new EventEmitter();
  const job: ActiveJob = {
    userId,
    searchId,
    abortController,
    emitter,
    lastEvent: null,
  };
  activeJobs.set(searchId, job);

  void runScrapeJob(job, query, location, maxResults);
  return job;
}

async function runScrapeJob(
  job: ActiveJob,
  query: string,
  location: string | null,
  maxResults: number
): Promise<void> {
  const { searchId, abortController } = job;
  const fullQuery = location && location.trim() ? `${query.trim()} ${location.trim()}` : query.trim();
  let browser: Browser | null = null;
  let totalSaved = 0;

  try {
    emitProgress(job, {
      type: 'status',
      searchId,
      phase: 'launching',
      message: 'Iniciando navegador Playwright (Chromium)...',
      current: 0,
      total: maxResults,
    });

    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
      ],
    });

    const context = await browser.newContext({
      locale: 'pt-BR',
      viewport: { width: 1280, height: 900 },
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    });

    const page = await context.newPage();

    if (abortController.signal.aborted) {
      throw new Error('ABORTED');
    }

    emitProgress(job, {
      type: 'status',
      searchId,
      phase: 'searching',
      message: `Pesquisando "${fullQuery}" no Google Maps...`,
      current: 0,
      total: maxResults,
    });

    const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(fullQuery)}?hl=pt-BR`;
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissConsentIfPresent(page);

    await Promise.race([
      page.waitForSelector('div[role="feed"] a.hfpxzc', { timeout: 15000 }),
      page.waitForSelector('h1.DUwDvf', { timeout: 15000 }),
    ]).catch(() => null);

    if (abortController.signal.aborted) {
      throw new Error('ABORTED');
    }

    const hasFeed = await page.locator('div[role="feed"]').count();

    // Bloqueio ou página inesperada é FALHA, não "nenhum resultado".
    if (/\/sorry\/|consent\.google\./.test(page.url())) {
      throw new Error('O Google bloqueou o acesso do servidor (verificação anti-robô ou consentimento). Tente mais tarde ou de outra rede.');
    }
    if (hasFeed === 0 && (await page.locator('h1.DUwDvf').count()) === 0) {
      const noResults = await page.getByText(/não encontrou|can't find|nenhum resultado/i).count();
      if (noResults === 0) {
        throw new Error('O Google Maps não carregou os resultados (lentidão, bloqueio ou mudança no layout).');
      }
    }

    if (hasFeed === 0) {
      const hasSingleHeading = await page.locator('h1.DUwDvf').count();
      if (hasSingleHeading > 0) {
        await page.waitForTimeout(800);
        const place = await extractPlaceDetails(page, page.url());
        if (place.name) {
          const { lead } = upsertLead({
            userId: job.userId,
            searchId,
            name: place.name,
            phone: place.phone,
            address: place.address,
            category: place.category,
            rating: place.rating,
            reviewsCount: place.reviewsCount,
            website: place.website,
            mapsUrl: place.mapsUrl,
            searchQuery: fullQuery,
          });
          totalSaved = 1;
          updateSearchTotal(searchId, totalSaved);
          emitProgress(job, {
            type: 'lead',
            searchId,
            current: 1,
            total: 1,
            lead,
            message: `1 estabelecimento extraído: ${place.name}`,
          });
        }
      }
    } else {
      emitProgress(job, {
        type: 'status',
        searchId,
        phase: 'scrolling',
        message: 'Carregando lista de estabelecimentos no painel de resultados...',
        current: 0,
        total: maxResults,
      });

      let stagnantIterations = 0;
      let previousCount = 0;

      for (let attempt = 0; attempt < 25; attempt++) {
        if (abortController.signal.aborted) {
          throw new Error('ABORTED');
        }

        const currentCount = await page.locator('div[role="feed"] a.hfpxzc').count();
        if (currentCount >= maxResults) break;

        const reachedEnd = await page.evaluate(() => Boolean(document.querySelector('.HlvSq')));
        if (reachedEnd) break;

        if (currentCount === previousCount) {
          stagnantIterations++;
          if (stagnantIterations >= 6) break;
        } else {
          stagnantIterations = 0;
          previousCount = currentCount;
        }

        await page.evaluate(() => {
          const feed = document.querySelector('div[role="feed"]');
          if (feed) {
            feed.scrollTop = feed.scrollHeight;
          }
        });

        await page.waitForTimeout(1200);
      }

      const cards = page.locator('div[role="feed"] a.hfpxzc');
      // Coleta os links antes e abre cada um em uma aba própria: assim o painel
      // nunca mostra dados do estabelecimento anterior.
      const places = await cards.evaluateAll((els) =>
        els.map((el) => ({ href: (el as HTMLAnchorElement).href, label: el.getAttribute('aria-label') || '' }))
      );
      const selected = places.slice(0, maxResults);
      const totalToProcess = selected.length;
      const savedIds = new Set<number>();
      const detail = await context.newPage();
      if (totalToProcess === 0) {
        const noResults = await page.getByText(/não encontrou|can't find|nenhum resultado/i).count();
        if (noResults === 0) throw new Error('A lista abriu, mas nenhum item foi reconhecido (o layout do Google Maps pode ter mudado).');
      }

      emitProgress(job, {
        type: 'status',
        searchId,
        phase: 'extracting',
        message: `${totalToProcess} estabelecimentos encontrados. Extraindo telefone e endereço...`,
        current: 0,
        total: totalToProcess,
      });

      let failures = 0;
      for (const [index, item] of selected.entries()) {
        if (abortController.signal.aborted) {
          throw new Error('ABORTED');
        }
        try {
          await detail.goto(item.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
          await detail.waitForSelector('h1.DUwDvf', { timeout: 10000 });
          await detail
            .waitForSelector('button[data-item-id="address"], button[data-item-id^="phone:"]', { timeout: 4000 })
            .catch(() => null);
          const place = await extractPlaceDetails(detail, item.href);
          const resolvedName = place.name || item.label;
          const { lead } = upsertLead({
            userId: job.userId,
            searchId,
            name: resolvedName,
            phone: place.phone,
            address: place.address,
            category: place.category,
            rating: place.rating,
            reviewsCount: place.reviewsCount,
            website: place.website,
            mapsUrl: place.mapsUrl,
            searchQuery: fullQuery,
          });
          savedIds.add(lead.id);
          totalSaved = savedIds.size;
          updateSearchTotal(searchId, totalSaved);
          emitProgress(job, {
            type: 'lead',
            searchId,
            phase: 'extracting',
            current: index + 1,
            total: totalToProcess,
            lead,
            message: `Extraído (${index + 1}/${totalToProcess}): ${resolvedName}`,
          });
        } catch {
          failures++;
          emitProgress(job, {
            type: 'progress',
            searchId,
            phase: 'extracting',
            current: index + 1,
            total: totalToProcess,
            message: `Ignorando item ${index + 1}/${totalToProcess} por tempo limite de carregamento.`,
          });
        }
      }
      if (totalToProcess > 0 && failures === totalToProcess) {
        throw new Error('Nenhum dos estabelecimentos encontrados pôde ser aberto.');
      }
    }

    updateSearchStatus(searchId, 'completed', totalSaved, null);
    emitProgress(job, {
      type: 'completed',
      searchId,
      phase: 'finishing',
      current: totalSaved,
      total: totalSaved,
      message:
        totalSaved > 0
          ? `Extração concluída: ${totalSaved} leads salvos no SQLite.`
          : 'Nenhum estabelecimento encontrado para os termos pesquisados.',
    });
  } catch (err) {
    const isAborted = err instanceof Error && err.message === 'ABORTED';
    if (isAborted) {
      updateSearchStatus(searchId, 'cancelled', totalSaved, 'Busca interrompida pelo usuário.');
      emitProgress(job, {
        type: 'cancelled',
        searchId,
        current: totalSaved,
        total: totalSaved,
        message: `Extração interrompida. ${totalSaved} leads salvos até o momento.`,
      });
    } else {
      const errorMessage =
        err instanceof Error ? err.message : 'Erro inesperado ao executar o Playwright.';
      updateSearchStatus(searchId, 'failed', totalSaved, errorMessage);
      emitProgress(job, {
        type: 'failed',
        searchId,
        current: totalSaved,
        total: totalSaved,
        error: errorMessage,
        message: `Falha na extração: ${errorMessage}`,
      });
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => null);
    }
    setTimeout(() => {
      activeJobs.delete(searchId);
    }, 30_000);
  }
}
