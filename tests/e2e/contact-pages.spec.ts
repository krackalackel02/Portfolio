import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

const WORKER = 'https://contact.paulkallarackel.com/send';

/** Serious and critical axe violations on the current page. */
async function blockingViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

/**
 * A stand-in for Cloudflare's Turnstile script, so tests never reach the network. Like the real widget it
 * adds the hidden cf-turnstile-response input and calls back with a token. Sized like the real one.
 */
const FAKE_TURNSTILE = `window.turnstile = {
  render(el, o) {
    const w = o.size === 'compact' ? 150 : 300, h = o.size === 'compact' ? 140 : 65;
    el.innerHTML = '<input type="hidden" name="cf-turnstile-response" value="e2e-token">' +
      '<div style="width:' + w + 'px;height:' + h + 'px;border:1px solid #888;display:flex;align-items:center;justify-content:center;font:12px sans-serif">Success!</div>';
    setTimeout(() => o.callback && o.callback('e2e-token'));
    window.__turnstileRenders = (window.__turnstileRenders || 0) + 1;
    return 'w1';
  },
  reset() { window.__turnstileResets = (window.__turnstileResets || 0) + 1; },
  remove() {},
};`;

async function mockTurnstile(page: Page) {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: FAKE_TURNSTILE }),
  );
}

/** Answers the Worker's POST with the given status and JSON body, with the CORS header it would send. */
async function mockWorker(page: Page, status: number, body: unknown) {
  const requests: string[] = [];
  await page.route(WORKER, (route: Route) => {
    requests.push(route.request().postData() ?? '');
    return route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin },
      body: JSON.stringify(body),
    });
  });
  return requests;
}

async function fillForm(page: Page) {
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByLabel('Message').fill('Could I buy a print of the second photo?');
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue('e2e-token');
}

test.describe('events', () => {
  test('shows the heading and the empty state', async ({ page }) => {
    const response = await page.goto('/events');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Events · Paul Kallarackel');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Events');
    await expect(page.getByText('No events yet.')).toBeVisible();
  });
});

test.describe('licensing', () => {
  test('renders the markdown page with its front matter title', async ({ page }) => {
    const response = await page.goto('/licensing');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Licensing and prints · Paul Kallarackel');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'How the photographs on this site can be used, how to license one, and how to order a print.',
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Licensing and prints');
    await expect(page.getByRole('heading', { level: 2, name: 'Prints' })).toBeVisible();
  });

  for (const [link, type] of [
    ['Ask about a licence', 'Licence'],
    ['Ask about a print', 'Print sale'],
  ] as const) {
    test(`"${link}" opens the form with ${type} selected`, async ({ page }) => {
      await mockTurnstile(page);
      await page.goto('/licensing');
      await page.getByRole('link', { name: link }).click();
      await expect(page).toHaveURL(/\/contact\?type=/);
      await expect(page.getByLabel("What's it about?")).toHaveValue(type);
    });
  }
});

test.describe('404', () => {
  test('has the heading and links home and to the gallery', async ({ page }) => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing here.');
    await expect(page.getByText("This page doesn't exist, or it moved.")).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Go to the gallery' })).toHaveAttribute('href', '/gallery');
    await expect(main.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });
});

test.describe('contact', () => {
  test.beforeEach(async ({ page }) => {
    await mockTurnstile(page);
  });

  test('shows the intro, form, privacy line and email fallback', async ({ page }) => {
    const response = await page.goto('/contact');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Contact · Paul Kallarackel');
    await expect(
      page.getByText("Have a gig, a print or a photo in mind? Send a note and I'll get back to you."),
    ).toBeVisible();
    await expect(page.getByLabel('Name (optional)')).toBeVisible();
    await expect(page.getByLabel("What's it about?")).toHaveValue('Other');
    await expect(page.getByText('Your message is used only to reply to you. Nothing is stored.')).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'hello@paulkallarackel.com' })).toHaveAttribute(
      'href',
      'mailto:hello@paulkallarackel.com',
    );
    await expect(page.getByRole('group', { name: 'Spam check' })).toBeVisible();
    await expect(
      page.getByText('Prefer email? Write to hello@paulkallarackel.com, or DM me on Instagram @kalla.snaps.'),
    ).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: '@kalla.snaps' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/kalla.snaps/',
    );
  });

  test('shows field errors in the error colour', async ({ page }) => {
    await page.goto('/contact');
    await page.getByRole('button', { name: 'Send message' }).click();
    const error = page.locator('#contact-email-error');
    await expect(error).toHaveText('Enter your email address.');
    const [errorColour, tokenColour] = await error.evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-error)';
      document.body.append(probe);
      const token = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el).color, token];
    });
    expect(errorColour).toBe(tokenColour);
    expect(await page.getByLabel('Email').evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(tokenColour);
  });

  test('reserves the compact widget height on the narrowest phones', async ({ page }) => {
    test.skip(test.info().project.name !== 'laptop', 'sets its own viewport');
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/contact');
    const box = page.locator('[data-turnstile]');
    await expect(box).toHaveCSS('min-height', '140px');
    await expect(page.locator('input[name="cf-turnstile-response"]')).toBeAttached();
    expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  });

  test('form controls are at least 44px tall', async ({ page }) => {
    await page.goto('/contact');
    for (const control of [
      page.getByLabel('Email'),
      page.getByLabel("What's it about?"),
      page.getByRole('button', { name: 'Send message' }),
    ]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('sends and shows success', async ({ page }) => {
    const requests = await mockWorker(page, 200, { ok: true, message: 'Sent.' });
    await page.goto('/contact?type=press');
    await fillForm(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    const statusEl = page.getByRole('status').filter({ hasText: 'Thanks' });
    await expect(statusEl).toHaveText("Thanks, your message is on its way. I'll reply to the email you gave.");
    await expect(statusEl).toBeInViewport();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain('alex@example.com');
    expect(requests[0]).toContain('Press');
    expect(requests[0]).toContain('e2e-token');
    await expect(page.getByLabel('Email')).toHaveValue('');
  });

  test('checks fields in the browser before sending', async ({ page }) => {
    const requests = await mockWorker(page, 200, { ok: true });
    await page.goto('/contact');
    await page.getByLabel('Email').fill('alex@example');
    await page.getByRole('button', { name: 'Send message' }).click();
    const email = page.getByLabel('Email');
    await expect(email).toBeFocused();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAccessibleDescription(/Enter a valid email address/);
    await expect(page.getByLabel('Message')).toHaveAccessibleDescription(/Enter a message/);
    expect(requests).toHaveLength(0);
  });

  test('shows field errors from the Worker (400)', async ({ page }) => {
    await mockWorker(page, 400, {
      ok: false,
      error: 'validation',
      message: 'Check the fields.',
      fields: { email: 'Enter a valid email address, like name@example.com.' },
    });
    await page.goto('/contact');
    await fillForm(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByLabel('Email')).toBeFocused();
    await expect(page.getByLabel('Email')).toHaveAccessibleDescription(/like name@example.com/);
  });

  test('shows the rate-limit message (429)', async ({ page }) => {
    await mockWorker(page, 429, { ok: false, error: 'rate_limited', message: 'x' });
    await page.goto('/contact');
    await fillForm(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('[data-status]')).toHaveText('Too many messages. Please try again in a minute.');
    await expect(page.locator('[data-status]')).toBeInViewport();
  });

  test('shows the daily-limit message (429 daily_limit)', async ({ page }) => {
    await mockWorker(page, 429, { ok: false, error: 'daily_limit', message: 'x' });
    await page.goto('/contact');
    await fillForm(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    const statusEl = page.locator('[data-status]');
    await expect(statusEl).toContainText("You've sent the most messages allowed for today.");
    await expect(statusEl.getByRole('link', { name: 'hello@paulkallarackel.com' })).toHaveAttribute(
      'href',
      'mailto:hello@paulkallarackel.com',
    );
  });

  test('falls back to the email link on a server error (500)', async ({ page }) => {
    await mockWorker(page, 500, { ok: false, error: 'misconfigured', message: 'x' });
    await page.goto('/contact');
    await fillForm(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    const statusEl = page.locator('[data-status]');
    await expect(statusEl).toContainText("Something went wrong and your message wasn't sent.");
    await expect(statusEl.getByRole('link', { name: 'hello@paulkallarackel.com' })).toHaveAttribute(
      'href',
      'mailto:hello@paulkallarackel.com',
    );
    await expect(statusEl.getByRole('link', { name: '@kalla.snaps' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/kalla.snaps/',
    );
    expect(await page.evaluate(() => (window as unknown as { __turnstileResets?: number }).__turnstileResets)).toBe(1);
  });

  test('announces the counter only near the limit', async ({ page }) => {
    await page.goto('/contact');
    const message = page.getByLabel('Message');
    await message.fill('x'.repeat(20));
    await expect(page.locator('[data-counter]')).toHaveText('20 / 500');
    await expect(page.locator('[data-counter-live]')).toHaveText('');
    await message.fill('x'.repeat(480));
    await expect(page.locator('[data-counter-live]')).toHaveText('20 characters left');
    // Between thresholds it keeps the last announcement rather than announcing every key.
    await message.press('x');
    await expect(page.locator('[data-counter]')).toHaveText('481 / 500');
    await expect(page.locator('[data-counter-live]')).toHaveText('20 characters left');
    await message.fill('x'.repeat(490));
    await expect(page.locator('[data-counter-live]')).toHaveText('10 characters left');
  });
});

test.describe('contact when Turnstile is blocked', () => {
  test('keeps pointing to email when the visitor tries to send', async ({ page }) => {
    await page.route('https://challenges.cloudflare.com/**', (route) => route.abort());
    const requests = await mockWorker(page, 200, { ok: true });
    await page.goto('/contact');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Message').fill('Hello');
    await page.getByRole('button', { name: 'Send message' }).click();
    const statusEl = page.locator('[data-status]');
    await expect(statusEl).toContainText("The spam check couldn't load");
    await expect(statusEl.getByRole('link', { name: 'hello@paulkallarackel.com' })).toBeVisible();
    expect(requests).toHaveLength(0);
  });
});

test.describe('contact without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('posts straight to the Worker and points to email for the spam check', async ({ page }) => {
    await page.goto('/contact');
    const form = page.locator('form[data-contact-form]');
    await expect(form).toHaveAttribute('action', WORKER);
    await expect(form).toHaveAttribute('method', 'post');
    await expect(page.getByText("The form's spam check needs JavaScript.")).toBeVisible();
    await expect(page.getByRole('group', { name: 'Spam check' })).toBeHidden();
  });
});

test('Turnstile loads only on /contact', async ({ page }) => {
  const loads: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith('https://challenges.cloudflare.com/')) loads.push(new URL(page.url()).pathname);
  });
  await mockTurnstile(page);
  for (const path of ['/', '/events', '/licensing', '/no-such-page', '/contact']) {
    await page.goto(path);
  }
  await expect.poll(() => loads).toEqual(['/contact']);
});

for (const path of ['/events', '/contact', '/licensing', '/no-such-page']) {
  test.describe(`${path} layout and accessibility`, () => {
    test.beforeEach(async ({ page }) => {
      await mockTurnstile(page);
    });

    test('has no horizontal overflow', async ({ page }) => {
      await page.goto(path);
      if (path === '/contact') await expect(page.locator('input[name="cf-turnstile-response"]')).toBeAttached();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`has no serious or critical axe violations in the ${colorScheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  });
}
