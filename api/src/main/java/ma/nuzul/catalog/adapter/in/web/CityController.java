package ma.nuzul.catalog.adapter.in.web;

import java.time.Duration;
import java.util.List;
import ma.nuzul.catalog.application.ListCitiesUseCase;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public list of searchable cities (story 4.2), open to anonymous callers for GET only. Feeds the city picker, so
 * the SPA always sends a name the search API matches exactly. Cacheable for 5 minutes: a new city appearing a few
 * minutes late is fine.
 */
@RestController
@RequestMapping("/api/v1/cities")
class CityController {

    static final Duration MAX_AGE = Duration.ofMinutes(5);

    private final ListCitiesUseCase cities;

    CityController(ListCitiesUseCase cities) {
        this.cities = cities;
    }

    @GetMapping
    ResponseEntity<CitiesResponse> list() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(MAX_AGE).cachePublic())
                .body(new CitiesResponse(cities.activeCities()));
    }

    record CitiesResponse(List<String> cities) {}
}
