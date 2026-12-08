package ma.nuzul.reservation.adapter.in.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import java.net.URI;
import java.util.Locale;
import java.util.UUID;
import ma.nuzul.reservation.application.CancelReservationUseCase;
import ma.nuzul.reservation.application.ConfirmReservationUseCase;
import ma.nuzul.reservation.application.HeldReservation;
import ma.nuzul.reservation.application.HoldReservationUseCase;
import ma.nuzul.reservation.application.ListReservationsUseCase;
import ma.nuzul.reservation.application.ReservationDetail;
import ma.nuzul.reservation.application.ReservationListPage;
import ma.nuzul.reservation.application.ReservationScope;
import ma.nuzul.reservation.application.ViewReservationUseCase;
import ma.nuzul.reservation.domain.Guest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/**
 * Guest reservations. The guest is always the token's subject; name and email come from its standard OIDC claims
 * ({@code name}, falling back to {@code preferred_username}; {@code email}), never from the request body.
 */
@RestController
@RequestMapping("/api/v1/reservations")
@PreAuthorize("hasRole('GUEST')")
class ReservationController {

    static final String IDEMPOTENCY_KEY = "Idempotency-Key";

    private final HoldReservationUseCase holds;
    private final ConfirmReservationUseCase confirmations;
    private final CancelReservationUseCase cancellations;
    private final ViewReservationUseCase views;
    private final ListReservationsUseCase lists;

    ReservationController(
            HoldReservationUseCase holds,
            ConfirmReservationUseCase confirmations,
            CancelReservationUseCase cancellations,
            ViewReservationUseCase views,
            ListReservationsUseCase lists) {
        this.holds = holds;
        this.confirmations = confirmations;
        this.cancellations = cancellations;
        this.views = views;
        this.lists = lists;
    }

    /** 201 for the first call and for every replay of the same key: the body is identical each time. */
    @PostMapping
    ResponseEntity<HeldReservation> hold(
            @AuthenticationPrincipal Jwt jwt,
            @RequestHeader(IDEMPOTENCY_KEY) UUID idempotencyKey,
            @Valid @RequestBody HoldReservationRequest request) {
        HeldReservation held = holds.hold(guest(jwt), idempotencyKey, request.toHoldRequest());
        URI location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(held.id())
                .toUri();
        return ResponseEntity.created(location).body(held);
    }

    /**
     * The guest's own reservations, one page of one scope ({@code upcoming} or {@code past}, lower case). A missing or
     * unknown scope, a negative page or a size outside 1 to {@value ListReservationsUseCase#MAX_SIZE} is 400
     * VALIDATION_FAILED, never clamped.
     */
    @GetMapping
    ReservationListPage list(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam @Pattern(regexp = "upcoming|past") String scope,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(ListReservationsUseCase.MAX_SIZE) int size) {
        return lists.list(jwt.getSubject(), ReservationScope.valueOf(scope.toUpperCase(Locale.ROOT)), page, size);
    }

    /**
     * The reservation as stored, for the hold or confirmation screen after a reload; another guest's reservation is
     * 404. A HELD reservation past {@code holdExpiresAt} is returned HELD: the client reads the expiry time.
     */
    @GetMapping("/{id}")
    ReservationDetail view(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return views.view(jwt.getSubject(), id);
    }

    /** 200 for the confirm and for every retry of it; another guest's reservation is 404. */
    @PostMapping("/{id}/confirm")
    ConfirmReservationUseCase.Confirmed confirm(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id,
            @Valid @RequestBody ConfirmReservationRequest request) {
        return confirmations.confirm(jwt.getSubject(), id, request.paymentToken());
    }

    /** 200 for the cancel and for every retry of it; another guest's reservation is 404, an expired hold 410. */
    @PostMapping("/{id}/cancel")
    CancelReservationUseCase.Cancelled cancel(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return cancellations.cancel(jwt.getSubject(), id);
    }

    static Guest guest(Jwt jwt) {
        String name = jwt.getClaimAsString("name");
        if (name == null || name.isBlank()) {
            name = jwt.getClaimAsString("preferred_username");
        }
        return new Guest(jwt.getSubject(), name, jwt.getClaimAsString("email"));
    }
}
