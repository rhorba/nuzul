package ma.nuzul.catalog.application;

import java.text.Collator;
import java.util.List;
import java.util.Locale;
import org.springframework.stereotype.Service;

/**
 * Sorts in Java with a French collator: "Essaouira" before "Fès" before "Tanger" whatever the database collation.
 * Bounded so a public call can never return an unbounded list; Morocco has far fewer cities with hotels.
 */
@Service
class CityListService implements ListCitiesUseCase {

    static final int MAX_CITIES = 500;

    private final CityCatalogPort cities;

    CityListService(CityCatalogPort cities) {
        this.cities = cities;
    }

    @Override
    public List<String> activeCities() {
        Collator collator = Collator.getInstance(Locale.FRENCH);
        return cities.activeCities(MAX_CITIES).stream()
                .distinct()
                .sorted(collator)
                .toList();
    }
}
