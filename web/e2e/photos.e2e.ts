import { hotelPath } from './support/admin-api';
import { signIn } from './support/auth';
import { ADMIN } from './support/env';
import { expect, test } from './support/fixtures';
import { noisePng } from './support/png';

/** Where compose's MinIO answers: the presigned PUTs and the photo URLs (CDN_BASE_URL) are on it locally. */
const S3_ORIGIN = 'http://localhost:9000';

// The stay fixture makes the hotel (retired after the test). Its public page has never been asked for, so the API's
// 30 s hotel-page cache cannot hold a copy from before the upload.
test('a hotel admin uploads a photo, sees it on the hotel page, then deletes it', async ({ page, stay }) => {
  const png = noisePng();

  await signIn(page, ADMIN);
  // Signed in (tokens in memory): goto signs in again silently, see signIn
  await page.goto(`/admin/hotels/${stay.hotelId}/photos`);
  await expect(page.getByRole('heading', { level: 1, name: `Photos — ${stay.hotelName}` })).toBeVisible();
  await expect(page.getByText('0 / 30 photos')).toBeVisible();
  await expect(page.getByText(/^Aucune photo pour le moment/)).toBeVisible();

  // A GIF is refused here, before any request
  const apiCalls: string[] = [];
  page.on('request', (req) => {
    if (/\/photos/.test(new URL(req.url()).pathname) && req.method() === 'POST') {
      apiCalls.push(req.url());
    }
  });
  const gifChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choisir des fichiers' }).click();
  await (await gifChooser).setFiles({ name: 'anim.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await expect(page.getByText('Non envoyé : utilisez une image JPEG, PNG ou WebP.')).toBeVisible();
  expect(apiCalls, 'a refused file must not reach the API').toEqual([]);

  // The PNG: presign, PUT straight to MinIO (no token: it is not the API), confirm. The PUT is held until the
  // progress bar has been seen: a local upload would otherwise end before it could be checked.
  let releasePut!: () => void;
  const putHeld = new Promise<void>((resolve) => (releasePut = resolve));
  await page.route(`${S3_ORIGIN}/**`, async (route) => {
    if (route.request().method() === 'PUT') {
      await putHeld;
    }
    await route.fallback();
  });
  const put = page.waitForRequest((req) => req.method() === 'PUT' && req.url().startsWith(`${S3_ORIGIN}/`));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choisir des fichiers' }).click();
  await (await chooser).setFiles({ name: 'patio.png', mimeType: 'image/png', buffer: png });
  const putRequest = await put;
  const bar = page.getByRole('progressbar', { name: 'Envoi de patio.png' });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute('aria-valuenow', /^(\d|[1-9]\d|100)$/);
  releasePut();
  // allHeaders, not headers(): headers() leaves out security-related ones such as authorization
  const putHeaders = await putRequest.allHeaders();
  expect(putHeaders['authorization'], 'the S3 PUT must not carry the token').toBeUndefined();
  expect(putHeaders['content-type']).toBe('image/png');
  const putResponse = await putRequest.response();
  expect(putResponse?.status()).toBe(200);

  // Done: the upload row leaves, the photo is in the grid and loaded (CSP img-src allows the photo origin)
  const thumb = page.getByRole('img', { name: `Photo 1 de ${stay.hotelName}` });
  await expect(thumb).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Envoi de patio.png' })).toHaveCount(0);
  await expect(page.getByText('1 / 30 photos')).toBeVisible();
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
  expect(apiCalls).toHaveLength(2);

  // The public hotel page shows it as its cover
  await page.goto(hotelPath(stay));
  await expect(page.getByRole('heading', { level: 1, name: stay.hotelName })).toBeVisible();
  const gallery = page.getByRole('region', { name: 'Photos' });
  const cover = gallery.getByRole('img', { name: `Photo 1 de ${stay.hotelName}` });
  await expect(cover).toBeVisible();
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
  await expect(gallery.getByText('Pas encore de photos')).toHaveCount(0);

  // Back on the admin page: delete it, after the confirm step
  await page.goto(`/admin/hotels/${stay.hotelId}/photos`);
  await expect(page.getByText('1 / 30 photos')).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer la photo 1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette photo ?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('img', { name: `Photo 1 de ${stay.hotelName}` })).toHaveCount(0);
  await expect(page.getByText('0 / 30 photos')).toBeVisible();
  await expect(page.getByText(/^Aucune photo pour le moment/)).toBeVisible();
});
