package ma.nuzul.inventory.adapter.in.web;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import ma.nuzul.inventory.application.ReadCalendarUseCase;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Per-night totals, reservations and rates of one of the caller's room types over the half-open range [from, to),
 * one entry per night, nights with no row included. The owner is always {@code jwt.sub}.
 */
@RestController
@RequestMapping("/api/v1/admin/room-types/{roomTypeId}/calendar")
@PreAuthorize("hasRole('HOTEL_ADMIN')")
class CalendarAdminController {

    private final ReadCalendarUseCase calendar;

    CalendarAdminController(ReadCalendarUseCase calendar) {
        this.calendar = calendar;
    }

    @GetMapping
    List<CalendarNightResponse> read(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID roomTypeId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return calendar.calendar(jwt.getSubject(), roomTypeId, from, to).stream()
                .map(CalendarNightResponse::from)
                .toList();
    }
}
