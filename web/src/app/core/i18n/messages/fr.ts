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
    lead: 'Cherchez des hôtels dans les villes du Maroc. La recherche arrive dans la prochaine version.',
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
