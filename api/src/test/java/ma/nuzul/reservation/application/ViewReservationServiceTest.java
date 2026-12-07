package ma.nuzul.reservation.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.RoomTypeLabel;
import ma.nuzul.catalog.RoomTypeLabels;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailCancellation;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailHotel;
import ma.nuzul.reservation.application.ReservationDetail.ReservationDetailRoomType;
import ma.nuzul.reservation.domain.CancellationPolicy;
import ma.nuzul.reservation.domain.Reservation;
import ma.nuzul.reservation.domain.ReservationStatus;
import ma.nuzul.shared.error.CodedException;
import ma.nuzul.shared.error.DomainValidationException;
import ma.nuzul.shared.error.NotFoundException;
import org.junit.jupiter.api.Test;

/** Story 4.4: the reservation detail is the guest-scoped row plus catalog's labels, as stored. */
class ViewReservationServiceTest {

    private static final String GUEST = "guest-1";
    private static final UUID ID = UUID.randomUUID();
    private static final UUID HOTEL = UUID.randomUUID();
    private static final UUID ROOM_TYPE = UUID.randomUUID();
    private static final Instant EXPIRES = Instant.parse("2026-11-21T10:10:00.123456Z");
    private static final Instant FREE_UNTIL = Instant.parse("2026-12-08T00:00:00Z");

    private final ReservationRepositoryPort reservations = mock(ReservationRepositoryPort.class);
    private final RoomTypeLabels labels = mock(RoomTypeLabels.class);
    private final ViewReservationService service = new ViewReservationService(reservations, labels);

    private static Reservation reservation(ReservationStatus status, CancellationPolicy policy) {
        return new Reservation(
                ID,
                GUEST,
                HOTEL,
                ROOM_TYPE,
                LocalDate.parse("2026-12-10"),
                LocalDate.parse("2026-12-12"),
                2,
                status,
                new BigDecimal("1400.50"),
                EXPIRES,
                UUID.randomUUID(),
                "Amina",
                "amina@guest.test",
                policy);
    }

    private void labelled() {
        when(labels.find(ROOM_TYPE))
                .thenReturn(Optional.of(new RoomTypeLabel(ROOM_TYPE, "Double", HOTEL, "Riad Atlas", "Marrakech")));
    }

    @Test
    void returnsTheStoredReservationWithCatalogNames() {
        when(reservations.findForGuest(ID, GUEST))
                .thenReturn(Optional.of(
                        reservation(ReservationStatus.CONFIRMED, new CancellationPolicy(true, FREE_UNTIL))));
        labelled();

        ReservationDetail detail = service.view(GUEST, ID);

        assertThat(detail)
                .isEqualTo(new ReservationDetail(
                        ID,
                        ReservationStatus.CONFIRMED,
                        EXPIRES,
                        new BigDecimal("1400.50"),
                        LocalDate.parse("2026-12-10"),
                        LocalDate.parse("2026-12-12"),
                        2,
                        new ReservationDetailCancellation(true, FREE_UNTIL),
                        new ReservationDetailRoomType(ROOM_TYPE, "Double"),
                        new ReservationDetailHotel(HOTEL, "Riad Atlas", "Marrakech")));
        assertThat(detail.totalMad().scale()).as("exact NUMERIC, scale kept").isEqualTo(2);
    }

    @Test
    void aHoldPastItsExpiryIsStillReturnedAsStored() {
        when(reservations.findForGuest(ID, GUEST))
                .thenReturn(Optional.of(reservation(ReservationStatus.HELD, CancellationPolicy.NON_REFUNDABLE)));
        labelled();

        ReservationDetail detail = service.view(GUEST, ID);

        assertThat(detail.status()).isEqualTo(ReservationStatus.HELD);
        assertThat(detail.holdExpiresAt()).isEqualTo(EXPIRES);
        assertThat(detail.cancellation()).isEqualTo(new ReservationDetailCancellation(false, null));
    }

    @Test
    void anotherGuestsOrAnUnknownReservationIsNotFound() {
        when(reservations.findForGuest(ID, GUEST)).thenReturn(Optional.empty());

        Throwable thrown = catchThrowable(() -> service.view(GUEST, ID));

        assertThat(thrown).isInstanceOf(NotFoundException.class);
        assertThat(((CodedException) thrown).code()).isEqualTo("RESERVATION_NOT_FOUND");
        verifyNoInteractions(labels);
    }

    @Test
    void aMissingIdIsAValidationError() {
        assertThat(catchThrowable(() -> service.view(GUEST, null))).isInstanceOf(DomainValidationException.class);
        assertThat(catchThrowable(() -> service.view(null, ID))).isInstanceOf(DomainValidationException.class);
        verifyNoInteractions(reservations, labels);
    }

    @Test
    void aRoomTypeCatalogNoLongerKnowsIsAnInternalError() {
        when(reservations.findForGuest(ID, GUEST))
                .thenReturn(Optional.of(reservation(ReservationStatus.HELD, CancellationPolicy.NON_REFUNDABLE)));
        when(labels.find(ROOM_TYPE)).thenReturn(Optional.empty());

        assertThat(catchThrowable(() -> service.view(GUEST, ID))).isInstanceOf(IllegalStateException.class);
    }
}
