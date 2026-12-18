import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, ValidatorFn } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SkeletonModule } from 'primeng/skeleton';
import { TableModule } from 'primeng/table';
import { Observable, forkJoin } from 'rxjs';
import {
  AdminApi,
  AdminHotel,
  AdminNotFoundError,
  AdminRoomType,
  AdminValidationError,
  RoomTypeInput,
} from '../../core/api/admin.api';
import { FieldError, fieldErrorOf, maxText, numberIn, requiredText } from './hotel-validators';
import type { SaveProblem } from './admin-form';

/** The API's RoomType.MAX_CAPACITY: guests a room type sleeps at most. */
export const MAX_CAPACITY = 20;

/** Skeleton rows while the hotel and its room types load. */
const SKELETON_ROWS = 3;

export type RoomTypesState =
  | { readonly status: 'loading' | 'error' | 'notFound' }
  | { readonly status: 'ready'; readonly hotel: AdminHotel; readonly roomTypes: readonly AdminRoomType[] };

/** The dialog's fields, in the order it shows them (the first invalid one gets focus). */
const FIELDS = ['name', 'capacity', 'bedConfig'] as const;
type Field = (typeof FIELDS)[number];
const isField = (name: string): name is Field => (FIELDS as readonly string[]).includes(name);

/**
 * Ordered as the API lists them: by name, then id. The browser's collation may differ from the database's on accents
 * or case, so a reload can order a few names differently.
 */
const byName = (a: AdminRoomType, b: AdminRoomType): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** Rows are kept by id, so a saved row keeps its Edit button (and the focus going back to it). */
const trackById = (_index: number, roomType: AdminRoomType): string => roomType.id;

/**
 * /admin/hotels/:id/room-types (story 5.1): the room types of one of the admin's hotels, each created or edited in a
 * dialog. A save updates the table from the server's answer (no reload). The dialog's edits are never wiped by a
 * failed save: it stays (or comes back) open with them and the error.
 */
@Component({
  selector: 'app-admin-room-types-page',
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    SkeletonModule,
    TableModule,
  ],
  templateUrl: './admin-room-types.page.html',
  styleUrl: './admin-room-types.page.scss',
})
export class AdminRoomTypesPage {
  private readonly api = inject(AdminApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hotelId = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  /** The button that opened the dialog: focus goes back to it when the dialog closes. */
  private opener: HTMLElement | null = null;

  protected readonly maxCapacity = MAX_CAPACITY;
  protected readonly trackById = trackById;
  protected readonly skeletons = Array.from({ length: SKELETON_ROWS }, (_, i) => i);
  protected readonly state = signal<RoomTypesState>({ status: 'loading' });

  protected readonly dialogOpen = signal(false);
  /** The room type being edited; null for a new one. */
  protected readonly editing = signal<AdminRoomType | null>(null);
  /** A save on its way: the button is disabled and further submits are ignored. */
  protected readonly saving = signal(false);
  /** Submitted at least once since the dialog opened: every field's error shows, touched or not. */
  protected readonly submitted = signal(false);
  protected readonly problem = signal<SaveProblem | undefined>(undefined);
  /** Said once a save went through. */
  private readonly saved = signal(false);

  /** The page's live status: loads, failures, saving and saved. Field and save errors are said where they show. */
  protected readonly status = computed(() => {
    const state = this.state();
    switch (state.status) {
      case 'loading':
        return { key: 'admin.roomTypes.loading' };
      case 'error':
        return { key: 'admin.roomTypes.unavailable' };
      case 'notFound':
        return { key: 'admin.roomTypes.notFound' };
    }
    if (this.saving()) {
      return { key: 'admin.roomTypes.dialog.saving' };
    }
    if (this.saved()) {
      return { key: 'admin.roomTypes.saved' };
    }
    return undefined;
  });

  /** Capacity text the browser could not read (validity.badInput): its null is not "empty". */
  private badCapacity = false;
  /** Required, unless the browser could not read what was typed: then it is "not a number". */
  private readonly capacityGiven: ValidatorFn = (control) => {
    if (this.badCapacity) {
      return { notNumber: true };
    }
    return control.value === null || control.value === '' ? { required: true } : null;
  };

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [requiredText, maxText(200)] }),
    capacity: new FormControl<number | null>(null, [this.capacityGiven, numberIn(1, MAX_CAPACITY, { whole: true })]),
    bedConfig: new FormControl('', { nonNullable: true, validators: [maxText(200)] }),
  });

  constructor() {
    this.load();
  }

  protected retry(): void {
    this.load();
  }

  /** Opens the dialog, empty for a new room type or filled from the row being edited, with no errors left over. */
  protected open(roomType: AdminRoomType | null, event: Event): void {
    // A save still on its way (its dialog closed meanwhile) owns the form: its answer may need it back
    if (this.saving()) {
      return;
    }
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.editing.set(roomType);
    this.badCapacity = false;
    this.form.reset({
      name: roomType?.name ?? '',
      capacity: roomType?.capacity ?? null,
      bedConfig: roomType?.bedConfig ?? '',
    });
    this.submitted.set(false);
    this.problem.set(undefined);
    this.saved.set(false);
    this.dialogOpen.set(true);
  }

  protected close(): void {
    this.dialogOpen.set(false);
  }

  /**
   * The dialog is in: focus on its first invalid field (it came back after a failed save), else its first field.
   * PrimeNG's own focusOnShow picks the first field in a browser but skips elements it measures as hidden, so the page
   * says it outright.
   */
  protected shown(): void {
    // onShow fires at the end of the opening motion, after the dialog already takes input: an admin already typing
    // in one of its fields stays there (a reopened failed save still moves to its first invalid field)
    const active = this.host.nativeElement.ownerDocument.activeElement;
    if (!this.submitted() && active instanceof HTMLElement && active.closest('#room-type-form')) {
      return;
    }
    const field = FIELDS.find((name) => this.form.controls[name].invalid && this.submitted()) ?? 'name';
    this.host.nativeElement.ownerDocument.getElementById(`room-type-${field}`)?.focus();
  }

  /** The dialog has gone (Save, Cancel, its close button or Escape): focus back on the button that opened it. */
  protected closed(): void {
    this.dialogOpen.set(false);
    const opener = this.opener;
    if (opener?.isConnected) {
      opener.focus();
    } else {
      // The opener left the table (its row was redrawn): the add button is the next best place
      this.host.nativeElement.querySelector<HTMLElement>('.add-room-type')?.focus();
    }
  }

  /** The error to show under a field: after it was touched or the dialog submitted. */
  protected errorOf(field: Field): FieldError | undefined {
    const control = this.form.controls[field];
    if (!control.invalid || !(control.touched || this.submitted())) {
      return undefined;
    }
    return fieldErrorOf(control.errors);
  }

  protected describedBy(field: Field, hint = false): string | null {
    const ids = [hint ? `room-type-${field}-hint` : '', this.errorOf(field) ? `room-type-${field}-error` : ''].filter(
      Boolean,
    );
    return ids.length > 0 ? ids.join(' ') : null;
  }

  /** On each input of the capacity: notes whether the browser could read it, and checks the field again. */
  protected checkCapacity(event: Event): void {
    this.badCapacity = (event.target as HTMLInputElement).validity?.badInput === true;
    this.form.controls.capacity.updateValueAndValidity();
  }

  protected submit(): void {
    const state = this.state();
    if (this.saving() || state.status !== 'ready') {
      return;
    }
    this.submitted.set(true);
    this.problem.set(undefined);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }
    this.saving.set(true);
    const input = this.input();
    const editing = this.editing();
    const call: Observable<AdminRoomType> =
      editing === null
        ? this.api.createRoomType(this.hotelId, input)
        : this.api.updateRoomType(this.hotelId, editing.id, input);
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (roomType) => {
        this.saving.set(false);
        this.store(roomType);
        this.saved.set(true);
        this.dialogOpen.set(false);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.saveFailed(error);
      },
    });
  }

  /** What is sent: trimmed text, a blank bed configuration left out (undefined). */
  private input(): RoomTypeInput {
    const value = this.form.getRawValue();
    const bedConfig = value.bedConfig.trim();
    return { name: value.name.trim(), capacity: value.capacity!, ...(bedConfig ? { bedConfig } : {}) };
  }

  /** The server's answer replaces the row it saved, or joins the table. */
  private store(roomType: AdminRoomType): void {
    this.state.update((state) => {
      if (state.status !== 'ready') {
        return state;
      }
      const others = state.roomTypes.filter((r) => r.id !== roomType.id);
      return { ...state, roomTypes: [...others, roomType].sort(byName) };
    });
  }

  private load(): void {
    this.state.set({ status: 'loading' });
    forkJoin({ hotel: this.api.getHotel(this.hotelId), roomTypes: this.api.listRoomTypes(this.hotelId) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ hotel, roomTypes }) => this.state.set({ status: 'ready', hotel, roomTypes }),
        error: (error: unknown) =>
          this.state.set({ status: error instanceof AdminNotFoundError ? 'notFound' : 'error' }),
      });
  }

  private saveFailed(error: unknown): void {
    // The dialog may have been closed meanwhile: it comes back with the edits and what went wrong
    this.dialogOpen.set(true);
    // Anything but a 400, a 404 included: the edits stay, so the admin can try again or copy them out
    if (!(error instanceof AdminValidationError)) {
      this.problem.set({ kind: 'failed' });
      return;
    }
    const messages = [...error.generalErrors];
    for (const [serverField, message] of Object.entries(error.fieldErrors)) {
      if (isField(serverField)) {
        const control = this.form.controls[serverField];
        control.setErrors({ ...control.errors, server: message });
        control.markAsTouched();
      } else {
        messages.push(`${serverField}: ${message}`);
      }
    }
    this.problem.set({ kind: 'rejected', messages });
    this.focusFirstInvalid();
  }

  private focusFirstInvalid(): void {
    const field = FIELDS.find((name) => this.form.controls[name].invalid);
    if (!field) {
      return;
    }
    afterNextRender(
      { write: () => this.host.nativeElement.ownerDocument.getElementById(`room-type-${field}`)?.focus() },
      { injector: this.injector },
    );
  }
}
