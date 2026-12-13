// Run against a local production build started with npm start.
import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 3000);
for (const path of ['/donate/success', '/donate/cancel']) {
  test('Checkout POST redirects to a clean GET at ' + path, async () => {
    const response = await fetch(origin + path + '?from=checkout', {
      method: 'POST',
      body: new URLSearchParams({ status: 'example' }),
      redirect: 'manual',
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), path);
    assert.equal(response.headers.get('cache-control'), 'no-store');

    const page = await fetch(origin + path, { redirect: 'manual' });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(await page.text(), /id="root"/);
  });
}
