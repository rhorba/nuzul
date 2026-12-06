import { Lang } from '../core/i18n/language.service';
import { nightsBetween } from './search-criteria';

const LOCALES: Record<Lang, string> = { fr: 'fr-FR', en: 'en-GB' };

function utc(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

/** "27–30 déc." / "27–30 Dec": dates are calendar days, so formatted in UTC to never shift by a zone offset. */
export function formatDateRange(checkIn: string, checkOut: string, lang: Lang): string {
  const format = new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return format.formatRange(utc(checkIn), utc(checkOut));
}

/** "dim. 27 déc." / "Sun 27 Dec": one night of a stay, in UTC like the range. */
export function formatNight(isoDate: string, lang: Lang): string {
  const format = new Intl.DateTimeFormat(LOCALES[lang], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return format.format(utc(isoDate));
}

/** Message key and count for "1 nuit" / "3 nuits" (Transloco has no plural rules without a plugin). */
export function nightsLabel(checkIn: string, checkOut: string): { key: 'stay.night' | 'stay.nights'; count: number } {
  const count = nightsBetween(checkIn, checkOut);
  return { key: count === 1 ? 'stay.night' : 'stay.nights', count };
}

/** "1 250 MAD" / "MAD 1,250": whole dirhams without decimals, otherwise two. */
export function formatMad(amount: number, lang: Lang): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(LOCALES[lang], {
    style: 'currency',
    currency: 'MAD',
    currencyDisplay: 'code',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
