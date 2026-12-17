import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AutoCompleteModule } from 'primeng/autocomplete';
import { AutoCompletePassThrough } from 'primeng/types/autocomplete';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { RadioButtonModule } from 'primeng/radiobutton';
import { SkeletonModule } from 'primeng/skeleton';
import { Observable } from 'rxjs';
import {
  AdminApi,
  AdminHotel,
  AdminNotFoundError,
  AdminValidationError,
  HotelInput,
  HotelStatus,
} from '../../core/api/admin.api';
import {
  FieldError,
  amenityList,
  fieldErrorOf,
  maxDecimals,
  maxText,
  numberIn,
  requiredText,
} from './hotel-validators';

export type FormLoadState = 'loading' | 'ready' | 'notFound' | 'error';

/** The fields, in the order the form shows them (the first invalid one gets focus). */
const FIELDS = ['name', 'city', 'address', 'stars', 'amenities', 'lat', 'lon', 'status'] as const;
type Field = (typeof FIELDS)[number];

/** The fields a server error is shown on; anything else (the status radios included) goes in the general list. */
const SERVER_FIELDS: readonly Field[] = FIELDS.filter((field) => field !== 'status');
const takesServerError = (name: string): name is Field => (SERVER_FIELDS as readonly string[]).includes(name);

/** The native number inputs: text the browser cannot read as a number reaches the form as null. */
type NumberField = 'stars' | 'lat' | 'lon';

/** "amenities[0]" or "address.line" names the control "amenities" or "address". */
const controlOf = (serverField: string): string => serverField.split(/[.[]/)[0];

const blankToUndefined = (value: string): string | undefined => value.trim() || undefined;
const nullToUndefined = <T>(value: T | null): T | undefined => value ?? undefined;

/** Server problems to show at the top of the form: the rejection itself, or a failure to save at all. */
export type SaveProblem = { readonly kind: 'rejected'; readonly messages: readonly string[] } | { readonly kind: 'failed' };

/**
 * Creates a hotel (admin/hotels/new) or edits one (admin/hotels/:id) (story 5.1). The two URLs are two routes, so the
 * page never switches mode in place. Client checks mirror the API's; the API's own 400 answer is still shown field by
 * field. A create goes on to the new hotel's room types (the admin's next step); an edit goes back to the list.
 */
@Component({
  selector: 'app-admin-hotel-form-page',
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    AutoCompleteModule,
    ButtonModule,
    InputTextModule,
    MessageModule,
    RadioButtonModule,
    SkeletonModule,
  ],
  templateUrl: './admin-hotel-form.page.html',
  styleUrl: './admin-hotel-form.page.scss',
})
export class AdminHotelFormPage {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id');
  /** The last pass-through given to the amenities input (see amenitiesPt). */
  private lastAmenitiesPt: { input: Record<string, string | null> } = { input: {} };

  protected readonly editing = this.id !== null;
  protected readonly state = signal<FormLoadState>(this.editing ? 'loading' : 'ready');
  /** A save on its way: the button is disabled and further submits are ignored. */
  protected readonly saving = signal(false);
  /** Submitted at least once: every field's error shows, touched or not. */
  protected readonly submitted = signal(false);
  protected readonly problem = signal<SaveProblem | undefined>(undefined);

  protected readonly heading = computed(() => {
    if (this.state() === 'notFound') {
      return 'admin.hotelForm.notFound';
    }
    return this.editing ? 'admin.hotelForm.editHeading' : 'admin.hotelForm.createHeading';
  });
  /** The page's live status: loading and saving. Field and save errors are said where they show. */
  protected readonly status = computed(() => {
    switch (this.state()) {
      case 'loading':
        return 'admin.hotelForm.loading';
      case 'error':
        return 'admin.hotelForm.unavailable';
      case 'notFound':
        return 'admin.hotelForm.notFound';
    }
    return this.saving() ? 'admin.hotelForm.saving' : '';
  });

  /** Number inputs whose text the browser could not read (validity.badInput): their null is not "empty". */
  private readonly badInputs = new Set<NumberField>();
  private readonly readable =
    (field: NumberField): ValidatorFn =>
    () =>
      this.badInputs.has(field) ? { notNumber: true } : null;

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [requiredText, maxText(200)] }),
    city: new FormControl('', { nonNullable: true, validators: [requiredText, maxText(200)] }),
    address: new FormControl('', { nonNullable: true, validators: [maxText(500)] }),
    stars: new FormControl<number | null>(null, [this.readable('stars'), numberIn(1, 5, { whole: true })]),
    amenities: new FormControl<string[]>([], { nonNullable: true, validators: [amenityList(50, 50)] }),
    lat: new FormControl<number | null>(null, [this.readable('lat'), numberIn(-90, 90), maxDecimals(6)]),
    lon: new FormControl<number | null>(null, [this.readable('lon'), numberIn(-180, 180), maxDecimals(6)]),
    status: new FormControl<HotelStatus>('ACTIVE', { nonNullable: true }),
  });

  constructor() {
    if (this.editing) {
      this.load();
    }
  }

  /** The error to show under a field: after it was touched or the form submitted. */
  protected errorOf(field: Field): FieldError | undefined {
    const control = this.form.controls[field];
    if (!control.invalid || !(control.touched || this.submitted())) {
      return undefined;
    }
    return fieldErrorOf(control.errors);
  }

  protected describedBy(field: Field, hint = false): string | null {
    const ids = [hint ? `hotel-${field}-hint` : '', this.errorOf(field) ? `hotel-${field}-error` : ''].filter(Boolean);
    return ids.length > 0 ? ids.join(' ') : null;
  }

  /**
   * The amenities chips input takes no aria-describedby of its own: PrimeNG's pass-through puts the attributes on its
   * inner input. Kept as one object while they are unchanged, so the input is not re-bound on every check.
   */
  protected amenitiesPt(): AutoCompletePassThrough {
    const describedBy = this.describedBy('amenities', true);
    const invalid = this.errorOf('amenities') ? 'true' : null;
    const last = this.lastAmenitiesPt;
    if (last.input['aria-describedby'] !== describedBy || last.input['aria-invalid'] !== invalid) {
      this.lastAmenitiesPt = { input: { 'aria-describedby': describedBy, 'aria-invalid': invalid } };
    }
    // The multiple-mode input reads its pass-through as `input`, a key PrimeNG's types do not list
    return this.lastAmenitiesPt as AutoCompletePassThrough;
  }

  /** On each input of a number field: notes whether the browser could read it, and checks the field again. */
  protected checkNumber(field: NumberField, event: Event): void {
    if ((event.target as HTMLInputElement).validity?.badInput === true) {
      this.badInputs.add(field);
    } else {
      this.badInputs.delete(field);
    }
    this.form.controls[field].updateValueAndValidity();
  }

  protected retry(): void {
    this.load();
  }

  protected submit(): void {
    if (this.saving()) {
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
    const id = this.id;
    const status = this.form.controls.status.value;
    const call: Observable<AdminHotel> =
      id === null ? this.api.createHotel(input) : this.api.updateHotel(id, { ...input, status });
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (hotel) => {
        // Still saving until the navigation settles (the next page may be a chunk to load): no second submit meanwhile
        const done = () => this.saving.set(false);
        const next = id === null ? ['/admin/hotels', hotel.id, 'room-types'] : ['/admin/hotels'];
        void this.router.navigate(next).then(done, done);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.saveFailed(error);
      },
    });
  }

  /**
   * What is sent: trimmed text; optional fields left empty are undefined, which AdminApi leaves out of the body.
   * Amenities are always sent: an edit replaces the whole list.
   */
  private input(): HotelInput {
    const value = this.form.getRawValue();
    return {
      name: value.name.trim(),
      city: value.city.trim(),
      address: blankToUndefined(value.address),
      stars: nullToUndefined(value.stars),
      amenities: value.amenities.map((a) => a.trim()).filter((a) => a !== ''),
      lat: nullToUndefined(value.lat),
      lon: nullToUndefined(value.lon),
    };
  }

  private load(): void {
    this.state.set('loading');
    this.api
      .getHotel(this.id!)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (hotel) => {
          this.form.reset({
            name: hotel.name,
            city: hotel.city,
            address: hotel.address ?? '',
            stars: hotel.stars,
            amenities: [...hotel.amenities],
            lat: hotel.lat,
            lon: hotel.lon,
            status: hotel.status,
          });
          this.state.set('ready');
        },
        error: (error: unknown) => this.state.set(error instanceof AdminNotFoundError ? 'notFound' : 'error'),
      });
  }

  private saveFailed(error: unknown): void {
    // Anything but a 400, a 404 included: the form and its edits stay, so the admin can try again or copy them out
    if (!(error instanceof AdminValidationError)) {
      this.problem.set({ kind: 'failed' });
      return;
    }
    const messages = [...error.generalErrors];
    for (const [serverField, message] of Object.entries(error.fieldErrors)) {
      const name = controlOf(serverField);
      if (takesServerError(name)) {
        const control = this.form.controls[name];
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
      { write: () => this.host.nativeElement.querySelector<HTMLElement>(`#hotel-${field}`)?.focus() },
      { injector: this.injector },
    );
  }
}
