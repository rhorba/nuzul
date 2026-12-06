import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HotelResult } from '../../core/api/search.api';
import { provideI18n } from '../../core/i18n/i18n.providers';
import { LANG_STORAGE_KEY, LanguageService } from '../../core/i18n/language.service';
import { SearchCriteria } from '../search-criteria';
import { formatMad } from '../stay-format';
import { HotelCard } from './hotel-card';

const CRITERIA: SearchCriteria = {
  city: 'Fès',
  checkIn: '2026-12-27',
  checkOut: '2026-12-30',
  guests: 3,
  rooms: 2,
  maxPrice: 900,
  stars: [4],
  amenities: ['pool'],
};

const HOTEL: HotelResult = {
  hotelId: 'h-1',
  name: 'Riad Fès',
  city: 'Fès',
  stars: 4,
  amenities: ['wifi', 'pool', 'hammam', 'spa', 'parking', 'helipad'],
  roomTypeId: 'rt-1',
  stayTotalMad: 4500,
  nightlyFromMad: 1500.5,
};

async function render(hotel: HotelResult = HOTEL, lang: 'fr' | 'en' = 'en') {
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideI18n()] });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  const fixture = TestBed.createComponent(HotelCard);
  fixture.componentRef.setInput('hotel', hotel);
  fixture.componentRef.setInput('criteria', CRITERIA);
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('HotelCard', () => {
  it('names the hotel in a heading that labels the card', async () => {
    const { el } = await render();
    const heading = el.querySelector('article h2')!;
    expect(text(heading)).toBe('Riad Fès');
    expect(el.querySelector('article')!.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(text(el.querySelector('.city'))).toBe('Fès');
  });

  it('says the stars in words, not only icons', async () => {
    const { el } = await render();
    const stars = el.querySelector('.stars')!;
    expect(stars.getAttribute('role')).toBe('img');
    expect(stars.getAttribute('aria-label')).toBe('4 stars');
    expect(text(stars)).toBe('★★★★');
  });

  it('uses the singular for one star and shows nothing when the hotel has no rating', async () => {
    expect(
      (await render({ ...HOTEL, stars: 1 })).el.querySelector('.stars')!.getAttribute('aria-label'),
    ).toBe('1 star');
    TestBed.resetTestingModule();
    expect((await render({ ...HOTEL, stars: null })).el.querySelector('.stars')).toBeNull();
  });

  it('shows four amenities then "+N more"; unknown keys show as typed', async () => {
    const { el } = await render();
    const items = Array.from(el.querySelectorAll('.amenities li')).map(text);
    expect(items).toEqual(['Wi-Fi', 'Pool', 'Hammam', 'Spa', '+2 more']);
    TestBed.resetTestingModule();
    const unknown = await render({ ...HOTEL, amenities: ['helipad', 'wifi'] });
    expect(Array.from(unknown.el.querySelectorAll('.amenities li')).map(text)).toEqual([
      'helipad',
      'Wi-Fi',
    ]);
  });

  it('hides the amenity list when there is none', async () => {
    const { el } = await render({ ...HOTEL, amenities: [] });
    expect(el.querySelector('.amenities')).toBeNull();
  });

  it('shows the stay total with its nights and the nightly "from" price', async () => {
    const { el } = await render();
    expect(el.querySelector('.total')!.textContent!.trim()).toBe(formatMad(4500, 'en'));
    expect(text(el.querySelector('.for-nights'))).toBe('Total for 3 nights');
    expect(el.querySelector('.nightly')!.textContent!.trim()).toBe(
      `from ${formatMad(1500.5, 'en')} / night per room`,
    );
  });

  it('formats money and texts in French after a language switch', async () => {
    const { fixture, el } = await render();
    await TestBed.inject(LanguageService).use('fr');
    await fixture.whenStable();
    expect(el.querySelector('.total')!.textContent!.trim()).toBe(formatMad(4500, 'fr'));
    expect(text(el.querySelector('.for-nights'))).toBe('Total pour 3 nuits');
    expect(el.querySelector('.stars')!.getAttribute('aria-label')).toBe('4 étoiles');
    expect(el.querySelector('.nightly')!.textContent!.trim()).toBe(
      `dès ${formatMad(1500.5, 'fr')} / nuit par chambre`,
    );
  });

  it('links to the hotel page with the stay (not the filters) in the query', async () => {
    const { el } = await render();
    const link = el.querySelector<HTMLAnchorElement>('a.see-rooms')!;
    expect(text(link)).toBe('See rooms');
    const url = new URL(link.href);
    expect(url.pathname).toBe('/hotels/h-1');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      checkIn: '2026-12-27',
      checkOut: '2026-12-30',
      guests: '3',
      rooms: '2',
    });
    // "See rooms" repeats on every card: the hotel name tells them apart for screen readers.
    expect(link.getAttribute('aria-describedby')).toBe(el.querySelector('h2')!.id);
  });
});
