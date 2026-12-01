import type { Messages } from './fr';

export const en: Messages = {
  title: {
    home: 'Nuzul · Hotels in Morocco',
    notFound: 'Page not found · Nuzul',
  },
  shell: {
    skipToContent: 'Skip to content',
    siteNav: 'Site navigation',
    darkMode: 'Dark mode',
    signIn: 'Sign in',
    signOut: 'Sign out',
    account: 'My account',
    switchLanguage: 'Français',
    switchLanguageLabel: 'Passer en français',
  },
  home: {
    heading: 'Find your stay in Morocco',
    lead: 'Riads and hotels across Moroccan cities, priced for your whole stay.',
  },
  search: {
    city: 'City',
    cityPlaceholder: 'Choose a city',
    dates: 'Stay dates',
    datesPlaceholder: 'Check-in – check-out',
    guests: 'Guests',
    rooms: 'Rooms',
    submit: 'Search',
    citiesFailed: 'Cities are not available right now.',
    retry: 'Try again',
    error: {
      missingCity: 'Choose a city.',
      badDates: 'Choose a check-in and a check-out date.',
      pastCheckIn: 'Check-in cannot be in the past.',
      beyondWindow: 'Check-in must be within the next 180 days.',
      checkOutNotAfterCheckIn: 'Check-out must be after check-in.',
      tooManyNights: 'A stay is at most 30 nights.',
      badGuests: 'Between 1 and 30 guests.',
      badRooms: 'Between 1 and 9 rooms.',
    },
  },
  stay: {
    night: '{{count}} night',
    nights: '{{count}} nights',
  },
  amenity: {
    wifi: 'Wi-Fi',
    breakfast: 'Breakfast',
    'air-conditioning': 'Air conditioning',
    pool: 'Pool',
    spa: 'Spa',
    hammam: 'Hammam',
    restaurant: 'Restaurant',
    'rooftop-terrace': 'Rooftop terrace',
    parking: 'Parking',
    'airport-shuttle': 'Airport shuttle',
  },
  notFound: {
    heading: 'Page not found',
    body: 'This page does not exist or has moved.',
    back: 'Back to home',
  },
};
