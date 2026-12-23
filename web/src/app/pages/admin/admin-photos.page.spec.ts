import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationInitStatus, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { Subject } from 'rxjs';
import {
  AdminApi,
  AdminConflictError,
  AdminHotel,
  AdminNotFoundError,
  AdminPhoto,
  AdminUnprocessableError,
  AdminValidationError,
  PhotoUpload,
} from '../../core/api/admin.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY } from '../../core/i18n/language.service';
import { AdminPhotosPage, MAX_PARALLEL_UPLOADS } from './admin-photos.page';

interface PresignCall {
  readonly hotelId: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly response: Subject<PhotoUpload>;
}

interface UploadCall {
  readonly upload: PhotoUpload;
  readonly file: Blob;
  readonly response: Subject<number>;
}

interface ConfirmCall {
  readonly key: string;
  readonly response: Subject<AdminPhoto>;
}

/** Each call returns a Subject the test answers when it wants. */
class FakeAdminApi {
  readonly hotels: Subject<AdminHotel>[] = [];
  readonly lists: Subject<readonly AdminPhoto[]>[] = [];
  readonly presigns: PresignCall[] = [];
  readonly puts: UploadCall[] = [];
  readonly confirms: ConfirmCall[] = [];
  readonly deletes: Subject<void>[] = [];
  readonly getHotel = vi.fn<(id: string) => Subject<AdminHotel>>(() => this.push(this.hotels));
  readonly listPhotos = vi.fn<(hotelId: string) => Subject<readonly AdminPhoto[]>>(() => this.push(this.lists));
  readonly presignPhoto = vi.fn((hotelId: string, contentType: string, sizeBytes: number) => {
    const response = new Subject<PhotoUpload>();
    this.presigns.push({ hotelId, contentType, sizeBytes, response });
    return response;
  });
  readonly uploadPhoto = vi.fn((upload: PhotoUpload, file: Blob) => {
    const response = new Subject<number>();
    this.puts.push({ upload, file, response });
    return response;
  });
  readonly confirmPhoto = vi.fn((...[, key]: [hotelId: string, key: string]) => {
    const response = new Subject<AdminPhoto>();
    this.confirms.push({ key, response });
    return response;
  });
  readonly deletePhoto = vi.fn<(hotelId: string, photoId: string) => Subject<void>>(() => this.push(this.deletes));

  private push<T>(list: Subject<T>[]): Subject<T> {
    const subject = new Subject<T>();
    list.push(subject);
    return subject;
  }
}

@Component({ template: '<h1>other page</h1>' })
class Blank {}

const HOTEL: AdminHotel = {
  id: 'h-1',
  name: 'Riad Yasmine',
  city: 'Fès',
  address: null,
  stars: 4,
  amenities: [],
  lat: null,
  lon: null,
  status: 'ACTIVE',
  version: 1,
};

function photo(n: number): AdminPhoto {
  return {
    id: `p-${n}`,
    url: `http://localhost:9000/nuzul-photos/hotels/h-1/p-${n}.png`,
    contentType: 'image/png',
    sizeBytes: 1000,
    createdAt: '2026-12-20T10:00:00Z',
  };
}

const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(i + 1));

function presigned(n = 1): PhotoUpload {
  return {
    key: `uploads/h-1/k-${n}`,
    url: `http://localhost:9000/nuzul-photos/uploads/h-1/k-${n}?sig`,
    headers: { 'Content-Type': 'image/png', 'Content-Length': '102400' },
    expiresAt: '2026-12-20T10:05:00Z',
  };
}

/** A file of the given type and size (the size is set, not filled, so a 6 MB file costs nothing). */
function file(name: string, type = 'image/png', size = 102_400): File {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

let api: FakeAdminApi;
let harness: RouterTestingHarness;

async function open(): Promise<void> {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, 'en');
  api = new FakeAdminApi();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'admin/hotels', component: Blank },
        { path: 'admin/hotels/:id/photos', component: AdminPhotosPage },
      ]),
      ...provideI18n(),
      providePrimeNG(),
      { provide: AdminApi, useValue: api },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  harness = await RouterTestingHarness.create('/admin/hotels/h-1/photos');
}

async function openWith(list: readonly AdminPhoto[]): Promise<void> {
  await open();
  answer(api.hotels.at(-1)!, HOTEL);
  answer(api.lists.at(-1)!, list);
  await stable();
}

function answer<T>(subject: Subject<T>, value: T): void {
  subject.next(value);
  subject.complete();
}

function el(): HTMLElement {
  return harness.routeNativeElement!;
}

async function stable(): Promise<void> {
  await harness.fixture.whenStable();
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const status = () => text(el().querySelector('[role="status"]'));
const counter = () => text(el().querySelector('.counter'));
const zone = () => el().querySelector<HTMLElement>('.drop-zone')!;
const chooseButton = () => el().querySelector<HTMLButtonElement>('button.choose-files')!;
const picker = () => el().querySelector<HTMLInputElement>('#photo-files')!;
const grid = () => Array.from(el().querySelectorAll<HTMLImageElement>('.photo-grid:not(.photos-skeleton) img'));
const uploadItems = () => Array.from(el().querySelectorAll<HTMLElement>('.uploads .upload'));
const item = (name: string) => uploadItems().find((li) => text(li.querySelector('.file-name')) === name)!;
const itemError = (name: string) => text(item(name).querySelector('.upload-error'));
/** The dialog may be moved out of the page (PrimeNG appends overlays to the body): look it up in the document. */
const dialog = () => document.querySelector<HTMLElement>('.delete-photo-dialog');

function dragEvent(type: string, files: readonly File[] = []): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', { value: { files, dropEffect: 'none' } });
  return event;
}

async function drop(...files: File[]): Promise<DragEvent> {
  const event = dragEvent('drop', files);
  zone().dispatchEvent(event);
  await stable();
  return event;
}

async function pick(...files: File[]): Promise<void> {
  const input = picker();
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await stable();
}

/** Answers the latest presign, emits the given progress values, then completes the PUT (a 2xx). */
async function upload(index: number, progress: readonly number[] = [0, 100]): Promise<void> {
  answer(api.presigns[index].response, presigned(index + 1));
  await stable();
  const put = api.puts.at(-1)!;
  for (const p of progress) {
    put.response.next(p);
  }
  put.response.complete();
  await stable();
}

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 100; tries++) {
    await stable();
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

afterEach(() => {
  // Overlays PrimeNG appended to the body outlive the test module
  document.querySelectorAll('.p-dialog-mask').forEach((mask) => mask.remove());
});

describe('AdminPhotosPage', () => {
  describe('loading', () => {
    it('loads the hotel and its photos together, with a skeleton meanwhile', async () => {
      await open();
      expect(api.getHotel).toHaveBeenCalledWith('h-1');
      expect(api.listPhotos).toHaveBeenCalledWith('h-1');
      expect(el().querySelector('.photos-skeleton')).not.toBeNull();
      expect(status()).toBe('Loading the photos…');
      expect(text(el().querySelector('h1'))).toBe('Photos');
    });

    it('shows the photos under the hotel name, with alt text, the count and a link back', async () => {
      await openWith(photos(2));
      expect(text(el().querySelector('h1'))).toBe('Photos — Riad Yasmine');
      expect(el().querySelector('.photos-skeleton')).toBeNull();
      expect(counter()).toBe('2 / 30 photos');
      expect(grid().map((img) => [img.getAttribute('src'), img.alt, img.getAttribute('loading')])).toEqual([
        [photo(1).url, 'Photo 1 of Riad Yasmine', 'lazy'],
        [photo(2).url, 'Photo 2 of Riad Yasmine', 'lazy'],
      ]);
      expect(el().querySelector('button.delete[aria-label="Delete photo 2"]')).not.toBeNull();
      const back = el().querySelector<HTMLAnchorElement>('a.back')!;
      expect(text(back)).toBe('My hotels');
      expect(back.getAttribute('href')).toBe('/admin/hotels');
      expect(status()).toBe('');
    });

    it('says there are no photos yet, the drop zone ready', async () => {
      await openWith([]);
      expect(text(el().querySelector('.empty'))).toBe('No photos yet. Add some so guests can see the hotel.');
      expect(counter()).toBe('0 / 30 photos');
      expect(chooseButton().disabled).toBe(false);
      expect(chooseButton().getAttribute('aria-describedby')).toBe('photo-hint');
      expect(text(el().querySelector('#photo-hint'))).toBe('JPEG, PNG or WebP, up to 5 MB each.');
      expect(picker().accept).toBe('image/jpeg,image/png,image/webp');
      expect(picker().multiple).toBe(true);
    });

    it('says the photos could not be loaded, and loads again on retry', async () => {
      await open();
      api.lists.at(-1)!.error(new HttpErrorResponse({ status: 500 }));
      await stable();
      expect(text(el().querySelector('.notice'))).toBe(
        'The photos could not be loaded. Check your connection and try again.',
      );
      expect(status()).toBe('The photos could not be loaded. Check your connection and try again.');
      el().querySelector<HTMLButtonElement>('.retry button')!.click();
      await stable();
      expect(api.getHotel).toHaveBeenCalledTimes(2);
      answer(api.hotels.at(-1)!, HOTEL);
      answer(api.lists.at(-1)!, []);
      await stable();
      expect(counter()).toBe('0 / 30 photos');
    });

    it('says the hotel was not found on a 404', async () => {
      await open();
      api.hotels.at(-1)!.error(new AdminNotFoundError());
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
      expect(status()).toBe('Hotel not found');
      expect(el().querySelector<HTMLAnchorElement>('a.back-to-hotels')!.getAttribute('href')).toBe('/admin/hotels');
      expect(el().querySelector('.drop-zone')).toBeNull();
    });
  });

  describe('uploading', () => {
    it('presigns, PUTs with progress, confirms, then shows the photo in the grid', async () => {
      await openWith(photos(1));
      const png = file('patio.png');
      await drop(png);
      expect(api.presignPhoto).toHaveBeenCalledWith('h-1', 'image/png', 102_400);
      // The presign is on its way: a bar at 0, labelled with the file
      let bar = item('patio.png').querySelector('p-progressbar')!;
      expect(bar.getAttribute('role')).toBe('progressbar');
      expect(bar.getAttribute('aria-label')).toBe('Uploading patio.png');
      expect(bar.getAttribute('aria-valuenow')).toBe('0');

      answer(api.presigns[0].response, presigned());
      await stable();
      expect(api.uploadPhoto).toHaveBeenCalledWith(presigned(), png);
      const put = api.puts[0].response;
      put.next(40);
      await stable();
      bar = item('patio.png').querySelector('p-progressbar')!;
      expect(bar.getAttribute('aria-valuenow')).toBe('40');
      put.next(100);
      await stable();
      expect(item('patio.png').querySelector('p-progressbar')!.getAttribute('aria-valuenow')).toBe('100');
      expect(api.confirmPhoto).not.toHaveBeenCalled();

      put.complete();
      await stable();
      expect(api.confirmPhoto).toHaveBeenCalledWith('h-1', 'uploads/h-1/k-1');
      expect(text(item('patio.png'))).toContain('Adding the photo…');
      expect(counter()).toBe('1 / 30 photos');

      answer(api.confirms[0].response, photo(2));
      await stable();
      expect(uploadItems()).toEqual([]);
      expect(grid().map((img) => img.getAttribute('src'))).toEqual([photo(1).url, photo(2).url]);
      expect(counter()).toBe('2 / 30 photos');
      expect(status()).toBe('Photo patio.png added.');
      expect(api.uploadPhoto).toHaveBeenCalledTimes(1);
    });

    it('takes files from the choose button too, and lets the same file be chosen again', async () => {
      await openWith([]);
      const input = picker();
      const clicked = vi.spyOn(input, 'click');
      chooseButton().click();
      expect(clicked).toHaveBeenCalled();
      expect(input.tabIndex).toBe(-1);

      await pick(file('a.jpg', 'image/jpeg'), file('b.webp', 'image/webp'));
      expect(api.presigns.map((c) => c.contentType)).toEqual(['image/jpeg', 'image/webp']);
      expect(input.value).toBe('');
    });

    it('does not add a photo the grid already has (a late answer)', async () => {
      await openWith(photos(1));
      await drop(file('patio.png'));
      await upload(0);
      answer(api.confirms[0].response, photo(1));
      await stable();
      expect(grid()).toHaveLength(1);
    });

    it.each([
      ['a GIF', file('anim.gif', 'image/gif'), 'Not sent: use a JPEG, PNG or WebP image.'],
      [
        'a 6 MB file',
        file('huge.png', 'image/png', 6 * 1024 * 1024),
        'Not sent: the file is over 5 MB. Use a smaller image.',
      ],
      ['an empty file', file('empty.png', 'image/png', 0), 'Not sent: the file is empty.'],
    ])('refuses %s inline, before any request', async (_, refused, message) => {
      await openWith([]);
      await drop(refused);
      expect(api.presignPhoto).not.toHaveBeenCalled();
      expect(itemError(refused.name)).toBe(message);
      expect(item(refused.name).querySelector('p-progressbar')).toBeNull();
      expect(item(refused.name).classList).toContain('rejected');
      expect(status()).toBe('Some files were not sent: the list says why.');
    });

    it('accepts a file of exactly 5 MB', async () => {
      await openWith([]);
      await drop(file('max.png', 'image/png', 5_242_880));
      expect(api.presignPhoto).toHaveBeenCalledWith('h-1', 'image/png', 5_242_880);
    });

    it('drops the refusals of an earlier choice, keeping failed uploads', async () => {
      await openWith([]);
      await drop(file('anim.gif', 'image/gif'), file('patio.png'));
      api.presigns[0].response.error(new HttpErrorResponse({ status: 0 }));
      await stable();
      expect(uploadItems()).toHaveLength(2);
      await drop(file('court.png'));
      expect(uploadItems().map((li) => text(li.querySelector('.file-name')))).toEqual(['patio.png', 'court.png']);
    });

    it('refuses the files past the free slots', async () => {
      await openWith(photos(28));
      await drop(file('a.png'), file('b.png'), file('c.png'));
      expect(api.presigns).toHaveLength(2);
      expect(itemError('c.png')).toBe(
        'Not sent: this hotel would have more than 30 photos. Delete one to add another.',
      );
    });

    it('disables the drop zone with a message when the hotel has 30 photos, ignoring drops', async () => {
      await openWith(photos(30));
      expect(counter()).toBe('30 / 30 photos');
      expect(chooseButton().disabled).toBe(true);
      expect(picker().disabled).toBe(true);
      expect(zone().classList).toContain('disabled');
      const message = 'This hotel has 30 photos, the most it can have. Delete one to add another.';
      expect(text(el().querySelector('.drop-zone .full'))).toBe(message);
      expect(chooseButton().getAttribute('aria-describedby')).toBe('photo-full');

      const over = dragEvent('dragover');
      zone().dispatchEvent(over);
      await stable();
      expect(over.defaultPrevented).toBe(true);
      expect(over.dataTransfer!.dropEffect).toBe('none');
      expect(zone().classList).not.toContain('over');
      const dropped = await drop(file('a.png'));
      expect(dropped.defaultPrevented).toBe(true);
      expect(api.presignPhoto).not.toHaveBeenCalled();
      expect(uploadItems()).toEqual([]);
    });

    it('marks the zone while files are dragged over it', async () => {
      await openWith([]);
      const over = dragEvent('dragover');
      zone().dispatchEvent(over);
      await stable();
      expect(over.dataTransfer!.dropEffect).toBe('copy');
      expect(zone().classList).toContain('over');
      zone().dispatchEvent(dragEvent('dragleave'));
      await stable();
      expect(zone().classList).not.toContain('over');
      zone().dispatchEvent(dragEvent('dragover'));
      await drop();
      expect(zone().classList).not.toContain('over');
      expect(uploadItems()).toEqual([]);
    });

    it('a drag event without data still counts', async () => {
      await openWith([]);
      const over = new Event('dragover', { cancelable: true });
      zone().dispatchEvent(over);
      const dropped = new Event('drop', { cancelable: true });
      zone().dispatchEvent(dropped);
      await stable();
      expect(over.defaultPrevented).toBe(true);
      expect(dropped.defaultPrevented).toBe(true);
      expect(uploadItems()).toEqual([]);
    });

    it('shows the full message on a 409 PHOTO_LIMIT_REACHED and reloads the photos for the count', async () => {
      await openWith(photos(2));
      await drop(file('patio.png'));
      api.presigns[0].response.error(new AdminConflictError('PHOTO_LIMIT_REACHED', []));
      await stable();
      expect(itemError('patio.png')).toBe('This hotel has 30 photos, the most it can have. Delete one to add another.');
      expect(api.listPhotos).toHaveBeenCalledTimes(2);
      answer(api.lists.at(-1)!, photos(30));
      await stable();
      expect(counter()).toBe('30 / 30 photos');
      expect(chooseButton().disabled).toBe(true);
      expect(el().querySelector('.photos-skeleton')).toBeNull();
      // Retrying with no slot left keeps the message and sends nothing
      item('patio.png').querySelector<HTMLButtonElement>('button.retry-upload')!.click();
      await stable();
      expect(api.presigns).toHaveLength(1);
      expect(itemError('patio.png')).toContain('the most it can have');
    });

    it('says the file could not be sent to storage on a failed PUT (403), and retries from the presign', async () => {
      await openWith([]);
      await drop(file('patio.png'));
      answer(api.presigns[0].response, presigned());
      await stable();
      api.puts[0].response.next(30);
      api.puts[0].response.error(new HttpErrorResponse({ status: 403 }));
      await stable();
      expect(itemError('patio.png')).toBe(
        'The file could not be sent to storage. Check your connection and try again.',
      );
      expect(item('patio.png').querySelector('p-progressbar')).toBeNull();
      expect(status()).toBe('Photo patio.png could not be added.');
      expect(api.confirmPhoto).not.toHaveBeenCalled();
      const retry = item('patio.png').querySelector<HTMLButtonElement>('button.retry-upload')!;
      expect(retry.getAttribute('aria-label')).toBe('Upload patio.png again');

      retry.click();
      await stable();
      expect(api.presigns).toHaveLength(2);
      await upload(1);
      expect(api.confirmPhoto).toHaveBeenCalledWith('h-1', 'uploads/h-1/k-2');
      answer(api.confirms[0].response, photo(1));
      await stable();
      expect(uploadItems()).toEqual([]);
      expect(grid()).toHaveLength(1);
    });

    it.each([
      [new AdminUnprocessableError('PHOTO_NOT_UPLOADED'), 'The upload did not arrive. Try again.'],
      [
        new AdminUnprocessableError('PHOTO_UPLOAD_MISMATCH'),
        'The uploaded file did not match what was announced. Try again.',
      ],
      [new AdminUnprocessableError(null), 'The photo could not be added. Check your connection and try again.'],
      [new HttpErrorResponse({ status: 0 }), 'The photo could not be added. Check your connection and try again.'],
    ])('says what went wrong when the confirm fails (%s), the PUT never sent again', async (error, message) => {
      await openWith([]);
      await drop(file('patio.png'));
      await upload(0);
      api.confirms[0].response.error(error);
      await stable();
      expect(itemError('patio.png')).toBe(message);
      expect(item('patio.png').querySelector('button.retry-upload')).not.toBeNull();
      expect(api.uploadPhoto).toHaveBeenCalledTimes(1);
      expect(counter()).toBe('0 / 30 photos');
    });

    it('says the server refused the file on a 400 presign', async () => {
      await openWith([]);
      await drop(file('patio.png'));
      api.presigns[0].response.error(new AdminValidationError({}, ['contentType: not allowed']));
      await stable();
      expect(itemError('patio.png')).toBe(
        'The server refused this file: use a JPEG, PNG or WebP image of 5 MB or less.',
      );
      expect(api.uploadPhoto).not.toHaveBeenCalled();
    });

    it('takes a 409 PHOTO_ALREADY_CONFIRMED as added: the item goes and the list is read again', async () => {
      await openWith([]);
      await drop(file('patio.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      expect(uploadItems()).toEqual([]);
      expect(api.listPhotos).toHaveBeenCalledTimes(2);
      answer(api.lists.at(-1)!, photos(1));
      await stable();
      expect(grid()).toHaveLength(1);
    });

    it('shows the not-found state when the reload after a refusal answers 404', async () => {
      await openWith([]);
      await drop(file('patio.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      api.lists.at(-1)!.error(new AdminNotFoundError());
      await stable();
      expect(text(el().querySelector('h1'))).toBe('Hotel not found');
    });

    it('keeps a photo confirmed while an older re-read was on its way', async () => {
      await openWith([]);
      await drop(file('a.png'), file('b.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      // b is confirmed before the re-read answers; the server read the list before b was in
      await upload(1);
      answer(api.confirms[1].response, photo(2));
      await stable();
      answer(api.lists.at(-1)!, [photo(1)]);
      await stable();
      expect(grid().map((img) => img.getAttribute('src'))).toEqual([photo(1).url, photo(2).url]);
      expect(counter()).toBe('2 / 30 photos');
    });

    it('takes only the latest re-read when several are on their way', async () => {
      await openWith([]);
      await drop(file('a.png'), file('b.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await upload(1);
      api.confirms[1].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      expect(api.listPhotos).toHaveBeenCalledTimes(3);
      const [older, latest] = api.lists.slice(-2);
      answer(latest, photos(2));
      answer(older, photos(1));
      await stable();
      expect(grid()).toHaveLength(2);
    });

    it('keeps the grid and the uploads when a re-read fails, and says so', async () => {
      await openWith([photo(1)]);
      await drop(file('a.png'), file('b.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      api.lists.at(-1)!.error(new HttpErrorResponse({ status: 503 }));
      await stable();
      expect(grid()).toHaveLength(1);
      expect(item('b.png')).toBeDefined();
      expect(status()).toBe('The photo list could not be refreshed. Reload the page to see the latest.');
    });

    it('removes a failed upload from the list', async () => {
      await openWith([]);
      await drop(file('patio.png'));
      api.presigns[0].response.error(new HttpErrorResponse({ status: 500 }));
      await stable();
      const dismiss = item('patio.png').querySelector<HTMLButtonElement>('button.dismiss')!;
      expect(dismiss.getAttribute('aria-label')).toBe('Remove patio.png from the list');
      dismiss.click();
      await stable();
      expect(uploadItems()).toEqual([]);
    });

    it(`uploads at most ${MAX_PARALLEL_UPLOADS} files at a time, the others waiting their turn`, async () => {
      await openWith([]);
      await drop(file('1.png'), file('2.png'), file('3.png'), file('4.png'), file('5.png'));
      expect(api.presigns).toHaveLength(3);
      expect(text(item('4.png'))).toContain('Waiting…');
      expect(counter()).toBe('0 / 30 photos');

      // One fails: the next starts
      api.presigns[1].response.error(new HttpErrorResponse({ status: 0 }));
      await stable();
      expect(api.presigns).toHaveLength(4);
      expect(api.presigns[3].sizeBytes).toBe(102_400);

      // One goes through: the last starts
      await upload(0);
      answer(api.confirms[0].response, photo(1));
      await stable();
      expect(api.presigns).toHaveLength(5);
      expect(text(item('5.png'))).not.toContain('Waiting…');
    });
  });

  describe('deleting', () => {
    const deleteButton = (index: number) =>
      el().querySelector<HTMLButtonElement>(`button.delete[aria-label="Delete photo ${index}"]`)!;
    const dialogButton = (cls: string) => dialog()!.querySelector<HTMLButtonElement>(`.${cls} button`)!;
    const opened = () => until(() => !!dialog() && text(dialog()).includes('Delete this photo?'), 'the dialog');
    const closed = () => until(() => dialog() === null, 'the dialog to close');

    it('asks first, and keeps the photo when the admin says so', async () => {
      await openWith(photos(2));
      const button = deleteButton(2);
      button.focus();
      button.click();
      await opened();
      expect(text(dialog()!.querySelector('.confirm-body'))).toBe(
        'Photo 2 will be removed from the hotel page. This cannot be undone.',
      );
      dialogButton('keep').click();
      await closed();
      expect(api.deletePhoto).not.toHaveBeenCalled();
      expect(grid()).toHaveLength(2);
      expect(document.activeElement).toBe(button);
    });

    it('removes the photo from the grid only after the 204', async () => {
      await openWith(photos(2));
      deleteButton(1).click();
      await opened();
      dialogButton('confirm-delete').click();
      await stable();
      expect(api.deletePhoto).toHaveBeenCalledWith('h-1', 'p-1');
      expect(grid()).toHaveLength(2);
      expect(text(dialogButton('confirm-delete'))).toBe('Deleting…');
      expect(dialogButton('keep').disabled).toBe(true);
      // Clicks while it is on its way are ignored
      dialogButton('confirm-delete').click();
      expect(api.deletePhoto).toHaveBeenCalledTimes(1);

      api.deletes[0].complete();
      await closed();
      expect(grid().map((img) => img.getAttribute('src'))).toEqual([photo(2).url]);
      expect(counter()).toBe('1 / 30 photos');
      expect(status()).toBe('Photo deleted.');
      // Its button left with it: focus goes to the choose button
      expect(document.activeElement).toBe(chooseButton());
    });

    it('reads out a second deletion too: each message is a new node in the live region', async () => {
      await openWith(photos(2));
      const message = () => el().querySelector('[role="status"] span');
      for (const [n, left] of [[1, 1], [1, 0]] as const) {
        deleteButton(n).click();
        await opened();
        const before = message();
        dialogButton('confirm-delete').click();
        await stable();
        api.deletes.at(-1)!.complete();
        await closed();
        expect(grid()).toHaveLength(left);
        expect(status()).toBe('Photo deleted.');
        expect(message()).not.toBe(before);
      }
    });

    it('does not bring back a photo deleted while a re-read was on its way', async () => {
      await openWith(photos(2));
      await drop(file('a.png'));
      await upload(0);
      api.confirms[0].response.error(new AdminConflictError('PHOTO_ALREADY_CONFIRMED', []));
      await stable();
      deleteButton(1).click();
      await opened();
      dialogButton('confirm-delete').click();
      await stable();
      api.deletes[0].complete();
      await closed();
      // The server read the list before the delete
      answer(api.lists.at(-1)!, photos(3));
      await stable();
      expect(grid().map((img) => img.getAttribute('src'))).toEqual([photo(2).url, photo(3).url]);
    });

    it('reloads the list when the photo is already gone (404)', async () => {
      await openWith(photos(2));
      deleteButton(1).click();
      await opened();
      dialogButton('confirm-delete').click();
      await stable();
      api.deletes[0].error(new AdminNotFoundError());
      await closed();
      expect(api.listPhotos).toHaveBeenCalledTimes(2);
      answer(api.lists.at(-1)!, [photo(2)]);
      await stable();
      expect(grid()).toHaveLength(1);
    });

    it('keeps the dialog open with an error when the delete fails, and tries again', async () => {
      await openWith(photos(1));
      deleteButton(1).click();
      await opened();
      dialogButton('confirm-delete').click();
      await stable();
      api.deletes[0].error(new HttpErrorResponse({ status: 500 }));
      await stable();
      expect(text(dialog()!.querySelector('.confirm-errors'))).toBe(
        'The photo could not be deleted. Check your connection and try again.',
      );
      expect(grid()).toHaveLength(1);
      dialogButton('confirm-delete').click();
      await stable();
      expect(api.deletePhoto).toHaveBeenCalledTimes(2);
      expect(text(dialog()!.querySelector('.confirm-errors'))).toBe('');
    });

    it('ignores another delete while one is on its way', async () => {
      await openWith(photos(2));
      deleteButton(1).click();
      await opened();
      dialogButton('confirm-delete').click();
      await stable();
      expect(deleteButton(2).disabled).toBe(true);
    });
  });
});
