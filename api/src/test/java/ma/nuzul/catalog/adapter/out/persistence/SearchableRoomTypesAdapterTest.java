package ma.nuzul.catalog.adapter.out.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * The argument checks and short-circuits of SearchableRoomTypes, which run before any query: the repositories are
 * null here, so reaching one would throw a NullPointerException. The queries are proven by SearchableRoomTypesIT.
 */
class SearchableRoomTypesAdapterTest {

    private final SearchableRoomTypesAdapter adapter = new SearchableRoomTypesAdapter(null, null, null);

    @Test
    void byHotelOfNoHotelsAnswersEmptyWithoutQuerying() {
        assertThat(adapter.byHotel(List.of())).isEmpty();
        assertThat(adapter.byHotel(null)).isEmpty();
    }

    @Test
    void aNegativePageIsRefused() {
        assertThatThrownBy(() -> adapter.activeInCity("Fes", List.of(), -1, 10))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("page");
    }

    @Test
    void aSizeOutsideOneToAHundredIsRefused() {
        assertThatThrownBy(() -> adapter.activeInCity("Fes", List.of(), 0, 0))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("size");
        assertThatThrownBy(() -> adapter.activeInCity("Fes", List.of(), 0, 101))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("size");
    }

    @Test
    void starsThatNoHotelCanHaveMatchNothingWithoutQuerying() {
        assertThat(adapter.activeInCity("Fes", List.of(0, 6, 65539), 0, 10)).isEmpty();
    }
}
