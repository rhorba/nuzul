package ma.nuzul.catalog.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class CityListServiceTest {

    private final List<Integer> limits = new ArrayList<>();

    private CityListService serviceReturning(List<String> fromDb) {
        return new CityListService(limit -> {
            limits.add(limit);
            return fromDb;
        });
    }

    @Test
    void sortsInFrenchOrderSoAccentedNamesSitWithTheirLetter() {
        var service = serviceReturning(List.of("Tanger", "Fès", "Agadir", "Essaouira", "Chefchaouen", "Marrakech"));

        assertThat(service.activeCities())
                .containsExactly("Agadir", "Chefchaouen", "Essaouira", "Fès", "Marrakech", "Tanger");
    }

    @Test
    void asksForAtMostTheCapAndDropsDuplicates() {
        var service = serviceReturning(List.of("Rabat", "Rabat", "Ouarzazate"));

        assertThat(service.activeCities()).containsExactly("Ouarzazate", "Rabat");
        assertThat(limits).containsExactly(CityListService.MAX_CITIES);
    }

    @Test
    void noActiveHotelMeansNoCity() {
        assertThat(serviceReturning(List.of()).activeCities()).isEmpty();
    }
}
