package ma.nuzul.catalog.adapter.out.persistence;

import java.util.List;
import ma.nuzul.catalog.application.CityCatalogPort;
import ma.nuzul.catalog.domain.HotelStatus;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class CityCatalogAdapter implements CityCatalogPort {

    private final HotelJpaRepository hotels;

    CityCatalogAdapter(HotelJpaRepository hotels) {
        this.hotels = hotels;
    }

    @Override
    @Transactional(readOnly = true)
    public List<String> activeCities(int limit) {
        if (limit <= 0) {
            throw new IllegalArgumentException("limit must be positive, was " + limit);
        }
        return hotels.findDistinctCitiesByStatus(HotelStatus.ACTIVE, Limit.of(limit));
    }
}
