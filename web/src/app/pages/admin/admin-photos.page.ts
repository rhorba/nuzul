import { Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { ProgressBarModule } from 'primeng/progressbar';
import { SkeletonModule } from 'primeng/skeleton';
import { EMPTY, Subject, catchError, forkJoin, last, switchMap, tap, throwError } from 'rxjs';
import {
  AdminApi,
  AdminConflictError,
  AdminHotel,
  AdminNotFoundError,
  AdminPhoto,
  AdminUnprocessableError,
  AdminValidationError,
  PHOTO_CONTENT_TYPES,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_PER_HOTEL,
} from '../../core/api/admin.api';

/** Uploads on their way at once; the others wait their turn. */
export const MAX_PARALLEL_UPLOADS = 3;

/** Skeleton tiles while the hotel and its photos load. */
const SKELETON_TILES = 6;

export type PhotosState =
  | { readonly status: 'loading' | 'error' | 'notFound' }
  | { readonly status: 'ready'; readonly hotel: AdminHotel; readonly photos: readonly AdminPhoto[] };

/** Why a file was refused before anything was sent. */
export type Rejection = 'type' | 'size' | 'empty' | 'full';

/** Why an upload failed; each has its own message. */
export type UploadFailure = 'full' | 'invalid' | 'storage' | 'notUploaded' | 'mismatch' | 'failed';

/**
 * One file the admin chose: refused on the spot, waiting for a slot, on its way (presign, PUT, then confirm) or failed.
 * A file that went through leaves the list: its photo is in the grid.
 */
export type UploadItem = { readonly id: number; readonly file: File } & (
  | { readonly status: 'rejected'; readonly reason: Rejection }
  | { readonly status: 'queued' }
  | { readonly status: 'uploading'; readonly progress: number }
  | { readonly status: 'confirming' }
  | { readonly status: 'failed'; readonly reason: UploadFailure }
);

interface Announcement {
  readonly key: string;
  readonly params?: Record<string, unknown>;
  /** Tells two equal messages apart, so the second is read out too. */
  readonly seq?: number;
}

/** The PUT to S3 failed: told apart from the API's own failures. */
class StorageError extends Error {
  override readonly name = 'StorageError';
}

const isActive = (item: UploadItem) =>
  item.status === 'queued' || item.status === 'uploading' || item.status === 'confirming';

function rejectionOf(file: File): Rejection | undefined {
  if (!PHOTO_CONTENT_TYPES.includes(file.type)) {
    return 'type';
  }
  if (file.size === 0) {
    return 'empty';
  }
  return file.size > PHOTO_MAX_BYTES ? 'size' : undefined;
}

function failureOf(error: unknown): UploadFailure {
  if (error instanceof StorageError) {
    return 'storage';
  }
  if (error instanceof AdminConflictError && error.code === 'PHOTO_LIMIT_REACHED') {
    return 'full';
  }
  if (error instanceof AdminValidationError) {
    return 'invalid';
  }
  if (error instanceof AdminUnprocessableError) {
    if (error.code === 'PHOTO_NOT_UPLOADED') {
      return 'notUploaded';
    }
    if (error.code === 'PHOTO_UPLOAD_MISMATCH') {
      return 'mismatch';
    }
  }
  return 'failed';
}

/**
 * /admin/hotels/:id/photos (story 5.3): the photos of one of the admin's hotels. Files are dropped or chosen, checked
 * here (type, size, free slots), then each goes presign → PUT straight to S3 (with progress) → confirm, at most
 * MAX_PARALLEL_UPLOADS at a time. The grid changes only on the server's answer (no optimistic add or delete).
 */
@Component({
  selector: 'app-admin-photos-page',
  imports: [RouterLink, TranslocoPipe, ButtonModule, DialogModule, MessageModule, ProgressBarModule, SkeletonModule],
  templateUrl: './admin-photos.page.html',
  styleUrl: './admin-photos.page.scss',
})
export class AdminPhotosPage {
  private readonly api = inject(AdminApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hotelId = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  private nextId = 0;
  /** The button that opened the delete dialog: focus goes back to it, if it is still there. */
  private opener: HTMLElement | null = null;

  protected readonly maxPhotos = PHOTO_MAX_PER_HOTEL;
  protected readonly maxMegabytes = PHOTO_MAX_BYTES / 1024 / 1024;
  protected readonly accept = PHOTO_CONTENT_TYPES.join(',');
  protected readonly skeletons = Array.from({ length: SKELETON_TILES }, (_, i) => i);
  protected readonly state = signal<PhotosState>({ status: 'loading' });
  protected readonly uploads = signal<readonly UploadItem[]>([]);
  protected readonly dragOver = signal(false);

  /** The photo the delete dialog asks about; null when it is closed. */
  protected readonly confirming = signal<{ readonly photo: AdminPhoto; readonly index: number } | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteFailed = signal(false);
  private readonly announcement = signal<Announcement | undefined>(undefined);
  private announcements = 0;
  /** Re-reads of the list: a newer one cancels the one on its way. */
  private readonly refreshes = new Subject<void>();
  /** What changed here while a re-read was on its way: its answer may be older than these. */
  private addedSinceRefresh = new Map<string, AdminPhoto>();
  private deletedSinceRefresh = new Set<string>();

  protected readonly photos = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.photos : [];
  });
  /** Slots left once the uploads on their way are in. */
  private readonly free = computed(
    () => PHOTO_MAX_PER_HOTEL - this.photos().length - this.uploads().filter(isActive).length,
  );
  protected readonly full = computed(() => this.state().status === 'ready' && this.free() <= 0);

  /** The page's live status: loads and failures, then what last happened. */
  protected readonly status = computed((): Announcement | undefined => {
    switch (this.state().status) {
      case 'loading':
        return { key: 'admin.photos.loading' };
      case 'error':
        return { key: 'admin.photos.unavailable' };
      case 'notFound':
        return { key: 'admin.photos.notFound' };
    }
    return this.announcement();
  });

  constructor() {
    this.refreshes
      .pipe(
        switchMap(() => {
          this.addedSinceRefresh = new Map();
          this.deletedSinceRefresh = new Set();
          return this.api.listPhotos(this.hotelId).pipe(
            catchError((error: unknown) => {
              this.refreshFailed(error);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((photos) => {
        const listed = photos.filter((p) => !this.deletedSinceRefresh.has(p.id));
        const added = [...this.addedSinceRefresh.values()].filter((p) => !listed.some((l) => l.id === p.id));
        this.updatePhotos(() => [...listed, ...added]);
      });
    this.load();
  }

  protected retry(): void {
    this.load();
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = this.full() ? 'none' : 'copy';
    }
    this.dragOver.set(!this.full());
  }

  protected onDragLeave(): void {
    this.dragOver.set(false);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.add(Array.from(input.files ?? []));
    // The same file can be chosen again (after a refusal, say)
    input.value = '';
  }

  /** Checks each file here first: a refused one gets its reason and nothing is sent for it. */
  protected add(files: readonly File[]): void {
    if (this.state().status !== 'ready' || this.full() || files.length === 0) {
      return;
    }
    let free = this.free();
    const added = files.map((file): UploadItem => {
      const id = this.nextId++;
      const reason = rejectionOf(file) ?? (free <= 0 ? 'full' : undefined);
      if (reason) {
        return { id, file, status: 'rejected', reason };
      }
      free--;
      return { id, file, status: 'queued' };
    });
    // The refusals of an earlier choice are dropped; failed uploads stay with their retry
    this.uploads.update((items) => [...items.filter((i) => i.status !== 'rejected'), ...added]);
    if (added.some((i) => i.status === 'rejected')) {
      this.announce('admin.photos.notSent');
    }
    this.pump();
  }

  /** Starts over from the presign: a new key and a new PUT (the old upload expires on its own). */
  protected retryUpload(item: UploadItem): void {
    if (this.free() <= 0) {
      this.patch(item.id, { status: 'failed', reason: 'full' });
      return;
    }
    this.patch(item.id, { status: 'queued' });
    this.pump();
  }

  protected dismiss(item: UploadItem): void {
    this.uploads.update((items) => items.filter((i) => i.id !== item.id));
  }

  /** Its button is disabled while a delete is on its way. */
  protected askDelete(photo: AdminPhoto, index: number, event: Event): void {
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.deleteFailed.set(false);
    this.confirming.set({ photo, index });
  }

  protected cancelDelete(): void {
    if (!this.deleting()) {
      this.confirming.set(null);
    }
  }

  /** The dialog has gone: focus back on its Delete button, or on the choose button when that photo left. */
  protected dialogClosed(): void {
    this.confirming.set(null);
    if (this.opener?.isConnected) {
      this.opener.focus();
    } else {
      this.host.nativeElement.querySelector<HTMLElement>('.choose-files')?.focus();
    }
  }

  protected confirmDelete(): void {
    const target = this.confirming();
    if (!target || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.deleteFailed.set(false);
    this.api
      .deletePhoto(this.hotelId, target.photo.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        complete: () => {
          this.deleting.set(false);
          this.updatePhotos((photos) => photos.filter((p) => p.id !== target.photo.id));
          this.addedSinceRefresh.delete(target.photo.id);
          this.deletedSinceRefresh.add(target.photo.id);
          this.announce('admin.photos.deleted');
          this.confirming.set(null);
        },
        error: (error: unknown) => {
          this.deleting.set(false);
          if (error instanceof AdminNotFoundError) {
            // Already gone (another tab, say): the list from the server says what is left
            this.confirming.set(null);
            this.refreshPhotos();
          } else {
            this.deleteFailed.set(true);
          }
        },
      });
  }

  /** Starts queued files while fewer than MAX_PARALLEL_UPLOADS are on their way. */
  private pump(): void {
    const items = this.uploads();
    let running = items.filter((i) => i.status === 'uploading' || i.status === 'confirming').length;
    for (const item of items) {
      if (running >= MAX_PARALLEL_UPLOADS) {
        return;
      }
      if (item.status === 'queued') {
        running++;
        this.upload(item);
      }
    }
  }

  private upload(item: UploadItem): void {
    const { id, file } = item;
    this.patch(id, { status: 'uploading', progress: 0 });
    this.api
      .presignPhoto(this.hotelId, file.type, file.size)
      .pipe(
        switchMap((upload) =>
          this.api.uploadPhoto(upload, file).pipe(
            catchError(() => throwError(() => new StorageError())),
            tap((progress) => this.patch(id, { status: 'uploading', progress })),
            // Confirmed once, after the 2xx: the PUT is never sent again for this key
            last(),
            switchMap(() => {
              this.patch(id, { status: 'confirming' });
              return this.api.confirmPhoto(this.hotelId, upload.key);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (photo) => {
          this.uploads.update((items) => items.filter((i) => i.id !== id));
          this.updatePhotos((photos) => (photos.some((p) => p.id === photo.id) ? photos : [...photos, photo]));
          this.addedSinceRefresh.set(photo.id, photo);
          this.announce('admin.photos.added', { name: file.name });
          this.pump();
        },
        error: (error: unknown) => {
          if (error instanceof AdminConflictError && error.code === 'PHOTO_ALREADY_CONFIRMED') {
            // It is in already (a confirm that answered late, say): the server's list shows it
            this.uploads.update((items) => items.filter((i) => i.id !== id));
            this.refreshPhotos();
          } else {
            const reason = failureOf(error);
            this.patch(id, { status: 'failed', reason });
            this.announce('admin.photos.uploadFailed', { name: file.name });
            if (reason === 'full') {
              // Another tab or admin filled it: the counter catches up
              this.refreshPhotos();
            }
          }
          this.pump();
        },
      });
  }

  private patch(id: number, change: DistributiveOmit<UploadItem, 'id' | 'file'>): void {
    this.uploads.update((items) =>
      items.map((i) => (i.id === id ? ({ id, file: i.file, ...change } as UploadItem) : i)),
    );
  }

  private updatePhotos(change: (photos: readonly AdminPhoto[]) => readonly AdminPhoto[]): void {
    this.state.update((state) => (state.status === 'ready' ? { ...state, photos: change(state.photos) } : state));
  }

  private load(): void {
    this.state.set({ status: 'loading' });
    forkJoin({ hotel: this.api.getHotel(this.hotelId), photos: this.api.listPhotos(this.hotelId) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ hotel, photos }) => this.state.set({ status: 'ready', hotel, photos }),
        error: (error: unknown) => this.loadFailed(error),
      });
  }

  /**
   * The grid from the server again, without the skeleton; the uploads on their way go on. Only the latest re-read
   * counts, and what was added or deleted here meanwhile is kept over its answer.
   */
  private refreshPhotos(): void {
    this.refreshes.next();
  }

  /** A failed re-read keeps the grid and the uploads; only a hotel that is gone changes the page. */
  private refreshFailed(error: unknown): void {
    if (error instanceof AdminNotFoundError) {
      this.state.set({ status: 'notFound' });
    } else {
      this.announce('admin.photos.refreshFailed');
    }
  }

  private announce(key: string, params?: Record<string, unknown>): void {
    this.announcement.set({ key, params, seq: ++this.announcements });
  }

  private loadFailed(error: unknown): void {
    this.state.set({ status: error instanceof AdminNotFoundError ? 'notFound' : 'error' });
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
