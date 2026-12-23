package ma.nuzul.search.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.shared.error.NotFoundException;
import org.junit.jupiter.api.Test;

/** Story 4.3: cache-aside in front of the transactional loader. */
class HotelPageServiceTest {

    private static final HotelStay STAY =
            new HotelStay(UUID.randomUUID(), LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 13), 2, 1);
    private static final HotelPage PAGE =
            new HotelPage(STAY.hotelId(), "Riad", "Marrakech", null, null, List.of(), List.of(), List.of());

    private final HotelPageCache cache = mock(HotelPageCache.class);
    private final HotelPageLoader loader = mock(HotelPageLoader.class);
    private final HotelPageService service = new HotelPageService(cache, loader);

    @Test
    void aHitIsAnsweredFromTheCacheWithoutLoading() {
        when(cache.get(STAY)).thenReturn(Optional.of(PAGE));

        assertThat(service.hotelPage(STAY)).isSameAs(PAGE);
        verifyNoInteractions(loader);
        verify(cache, never()).put(any(), any());
    }

    @Test
    void aMissLoadsThenStoresThePage() {
        when(cache.get(STAY)).thenReturn(Optional.empty());
        when(loader.load(STAY)).thenReturn(PAGE);

        assertThat(service.hotelPage(STAY)).isSameAs(PAGE);
        var order = inOrder(cache, loader);
        order.verify(cache).get(STAY);
        order.verify(loader).load(STAY);
        order.verify(cache).put(STAY, PAGE);
    }

    @Test
    void notFoundPropagatesAndNothingIsCached() {
        when(cache.get(STAY)).thenReturn(Optional.empty());
        when(loader.load(STAY)).thenThrow(new NotFoundException(HotelPageLoader.HOTEL_NOT_FOUND, "nope"));

        assertThatThrownBy(() -> service.hotelPage(STAY))
                .isInstanceOf(NotFoundException.class)
                .satisfies(e -> assertThat(((NotFoundException) e).code()).isEqualTo("HOTEL_NOT_FOUND"));
        verify(cache, never()).put(any(), any());
    }
}
