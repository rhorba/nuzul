/** French: the reference language. `en.ts` must have exactly the same keys (checked by the compiler). */
export const fr = {
  title: {
    home: 'Nuzul · Hôtels au Maroc',
    notFound: 'Page introuvable · Nuzul',
  },
  shell: {
    skipToContent: 'Aller au contenu',
    siteNav: 'Navigation du site',
    darkMode: 'Mode sombre',
    signIn: 'Se connecter',
    signOut: 'Se déconnecter',
    account: 'Mon compte',
    switchLanguage: 'English',
    switchLanguageLabel: 'Switch to English',
  },
  home: {
    heading: 'Trouvez votre séjour au Maroc',
    lead: 'Riads et hôtels dans les villes du Maroc, au prix total du séjour.',
  },
  search: {
    city: 'Ville',
    cityPlaceholder: 'Choisissez une ville',
    dates: 'Dates du séjour',
    datesPlaceholder: 'Arrivée – départ',
    guests: 'Voyageurs',
    rooms: 'Chambres',
    submit: 'Rechercher',
    citiesFailed: 'Les villes ne sont pas disponibles pour le moment.',
    retry: 'Réessayer',
    error: {
      missingCity: 'Choisissez une ville.',
      badDates: "Choisissez une date d'arrivée et une date de départ.",
      pastCheckIn: "L'arrivée ne peut pas être dans le passé.",
      beyondWindow: "L'arrivée doit être dans les 180 prochains jours.",
      checkOutNotAfterCheckIn: "Le départ doit être après l'arrivée.",
      tooManyNights: 'Un séjour dure au plus 30 nuits.',
      badGuests: 'Entre 1 et 30 voyageurs.',
      badRooms: 'Entre 1 et 9 chambres.',
    },
  },
  stay: {
    night: '{{count}} nuit',
    nights: '{{count}} nuits',
  },
  amenity: {
    wifi: 'Wi-Fi',
    breakfast: 'Petit-déjeuner',
    'air-conditioning': 'Climatisation',
    pool: 'Piscine',
    spa: 'Spa',
    hammam: 'Hammam',
    restaurant: 'Restaurant',
    'rooftop-terrace': 'Terrasse sur le toit',
    parking: 'Parking',
    'airport-shuttle': 'Navette aéroport',
  },
  notFound: {
    heading: 'Page introuvable',
    body: "Cette page n'existe pas ou a été déplacée.",
    back: "Retour à l'accueil",
  },
};

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** Shape every language must match. */
export type Messages = Widen<typeof fr>;
