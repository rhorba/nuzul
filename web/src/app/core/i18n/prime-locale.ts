import { Injectable, effect, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PrimeNG } from 'primeng/config';
import { Translation } from 'primeng/api';
import { Lang } from './language.service';

/** PrimeNG's own texts (date picker day and month names, first day of week, aria labels) per app language. */
export const PRIME_LOCALES: Record<Lang, Translation> = {
  fr: {
    firstDayOfWeek: 1,
    dayNames: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
    dayNamesShort: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
    dayNamesMin: ['D', 'L', 'M', 'M', 'J', 'V', 'S'],
    monthNames: [
      'janvier',
      'février',
      'mars',
      'avril',
      'mai',
      'juin',
      'juillet',
      'août',
      'septembre',
      'octobre',
      'novembre',
      'décembre',
    ],
    monthNamesShort: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    dateFormat: 'dd/mm/yy',
    today: "Aujourd'hui",
    clear: 'Effacer',
    weekHeader: 'Sem.',
    emptyMessage: 'Aucun résultat',
    aria: {
      previous: 'Précédent',
      next: 'Suivant',
      close: 'Fermer',
      star: '1 étoile',
      stars: '{star} étoiles',
    },
  },
  en: {
    firstDayOfWeek: 1,
    dayNames: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    dayNamesShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    dayNamesMin: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
    monthNames: [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ],
    monthNamesShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    dateFormat: 'dd/mm/yy',
    today: 'Today',
    clear: 'Clear',
    weekHeader: 'Wk',
    emptyMessage: 'No results',
    aria: {
      previous: 'Previous',
      next: 'Next',
      close: 'Close',
      star: '1 star',
      stars: '{star} stars',
    },
  },
};

/** Keeps PrimeNG's translation in step with the active app language; created by an app initializer. */
@Injectable({ providedIn: 'root' })
export class PrimeLocaleSync {
  private readonly prime = inject(PrimeNG);
  private readonly transloco = inject(TranslocoService);

  constructor() {
    effect(() => {
      const lang: Lang = this.transloco.activeLang() === 'en' ? 'en' : 'fr';
      this.prime.setTranslation(PRIME_LOCALES[lang]);
    });
  }
}
