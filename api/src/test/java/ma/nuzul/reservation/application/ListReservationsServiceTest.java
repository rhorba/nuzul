package ma.nuzul.reservation.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import ma.nuzul.catalog.RoomTypeLabel;
import ma.nuzul.catalog.RoomTypeLabels;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailHotel;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailRoomType;
import ma.nuzul.reservation.domain.CancellationPolicy;
import ma.nuzul.reservation.domain.Reservation;
import ma.nuzul.reservation.domain.ReservationStatus;
import ma.nuzul.shared.error.DomainValidationException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Story 4.5: a page of the guest's reservations, size + 1 fetched for hasMore, names in one catalog call. */
class ListReservationsServiceTest {

    private static final String GUEST = "guest-1";
    private static final UUID HOTEL = UUID.randomUUID();
    private static final UUID ROOM_A = UUID.randomUUID();
    private static final UUID ROOM_B = UUID.randomUUID();
    private static final Instant EXPIRES = Instant.parse("2026-11-21T10:10:00.123456Z");

    /*
     * 23:30 UTC on Dec 7 is 00:30 on Dec 8 at UTC+1: "today" must come from the clock's zone, not UTC. A fixed offset
     * stands in for Africa/Casablanca so the test does not depend on the JDK's tzdata (JDK 21 and 25 disagree on 2026).
     */
    private static final Instant NOW = Instant.parse("2026-12-07T23:30:00Z");
    private static final LocalDate CASABLANCA_TODAY = LocalDate.parse("2026-12-08");

    private final ReservationRepositoryPort reservations = mock(ReservationRepositoryPort.class);
    private final RoomTypeLabels labels = mock(RoomTypeLabels.class);
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.ofHours(1));
    private final ListReservationsService service = new ListReservationsService(reservations, labels, clock);

    private static Reservation reservation(UUID roomTypeId) {
        return new Reservation(
                UUID.randomUUID(),
                GUEST,
                HOTEL,
                roomTypeId,
                LocalDate.parse("2026-12-10"),
                LocalDate.parse("2026-12-12"),
                2,
                ReservationStatus.CONFIRMED,
                new BigDecimal("1400.50"),
                EXPIRES,
                UUID.randomUUID(),
                "Amina",
                "amina@guest.test",
                CancellationPolicy.NON_REFUNDABLE);
    }

    private static List<Reservation> rows(int n) {
        List<Reservation> rows = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            rows.add(reservation(i % 2 == 0 ? ROOM_A : ROOM_B));
        }
        return rows;
    }

    private void labelled() {
        when(labels.findAll(anyCollection()))
                .thenReturn(Map.of(
                        ROOM_A, new RoomTypeLabel(ROOM_A, "Double", HOTEL, "Riad Atlas", "Marrakech"),
                        ROOM_B, new RoomTypeLabel(ROOM_B, "Suite", HOTEL, "Riad Atlas", "Marrakech")));
    }

    @Test
    void asksForOneRowMoreThanTheSizeAtTheRightOffsetWithClockNowAndTheCasablancaDate() {
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(List.of());
        labelled();

        service.list(GUEST, ReservationScope.PAST, 3, 20);

        verify(reservations).findPageForGuest(GUEST, ReservationScope.PAST, CASABLANCA_TODAY, NOW, 60L, 21);
    }

    @Test
    void theOffsetDoesNotOverflowOnAHugePage() {
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(List.of());
        labelled();

        service.list(GUEST, ReservationScope.UPCOMING, Integer.MAX_VALUE, 50);

        verify(reservations)
                .findPageForGuest(GUEST, ReservationScope.UPCOMING, CASABLANCA_TODAY, NOW, Integer.MAX_VALUE * 50L, 51);
    }

    @Test
    void theExtraRowMeansHasMoreAndIsNotShown() {
        List<Reservation> rows = rows(3);
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(rows);
        labelled();

        ReservationListPage page = service.list(GUEST, ReservationScope.UPCOMING, 0, 2);

        assertThat(page.hasMore()).isTrue();
        assertThat(page.page()).isZero();
        assertThat(page.size()).isEqualTo(2);
        assertThat(page.items())
                .extracting(ReservationListItem::id)
                .containsExactly(rows.get(0).id(), rows.get(1).id());
    }

    @Test
    void anExactlyFullPageHasNoMore() {
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(rows(2));
        labelled();

        assertThat(service.list(GUEST, ReservationScope.UPCOMING, 0, 2).hasMore())
                .isFalse();
    }

    @SuppressWarnings("unchecked")
    @Test
    void namesTheWholePageInOneCatalogCallAndKeepsTheStoredFields() {
        List<Reservation> rows = rows(3);
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(rows);
        labelled();

        ReservationListPage page = service.list(GUEST, ReservationScope.UPCOMING, 0, 20);

        ArgumentCaptor<Collection<UUID>> ids = ArgumentCaptor.forClass(Collection.class);
        verify(labels).findAll(ids.capture());
        assertThat(Set.copyOf(ids.getValue())).isEqualTo(Set.of(ROOM_A, ROOM_B));
        Reservation first = rows.get(0);
        assertThat(page.items().get(0))
                .isEqualTo(new ReservationListItem(
                        first.id(),
                        ReservationStatus.CONFIRMED,
                        LocalDate.parse("2026-12-10"),
                        LocalDate.parse("2026-12-12"),
                        2,
                        new BigDecimal("1400.50"),
                        EXPIRES,
                        new ReservationDetailHotel(HOTEL, "Riad Atlas", "Marrakech"),
                        new ReservationDetailRoomType(ROOM_A, "Double")));
        assertThat(page.items().get(1).roomType().name()).isEqualTo("Suite");
        assertThat(page.items().get(0).totalMad().scale())
                .as("exact NUMERIC, scale kept")
                .isEqualTo(2);
    }

    @Test
    void aRoomTypeCatalogNoLongerKnowsIsAnInternalError() {
        when(reservations.findPageForGuest(anyString(), any(), any(), any(), anyLong(), anyInt()))
                .thenReturn(rows(1));
        when(labels.findAll(anyCollection())).thenReturn(Map.of());

        assertThat(catchThrowable(() -> service.list(GUEST, ReservationScope.PAST, 0, 20)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void outOfRangeArgumentsAreValidationErrorsBeforeAnyRead() {
        assertThat(catchThrowable(() -> service.list(null, ReservationScope.PAST, 0, 20)))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("guest is required");
        assertThat(catchThrowable(() -> service.list(GUEST, null, 0, 20)))
                .isInstanceOf(DomainValidationException.class)
                .hasMessage("scope is required");
        assertThat(catchThrowable(() -> service.list(GUEST, ReservationScope.PAST, -1, 20)))
                .isInstanceOf(DomainValidationException.class);
        assertThat(catchThrowable(() -> service.list(GUEST, ReservationScope.PAST, 0, 0)))
                .isInstanceOf(DomainValidationException.class);
        assertThat(catchThrowable(() -> service.list(GUEST, ReservationScope.PAST, 0, 51)))
                .isInstanceOf(DomainValidationException.class);
        verifyNoInteractions(reservations, labels);
    }
}
