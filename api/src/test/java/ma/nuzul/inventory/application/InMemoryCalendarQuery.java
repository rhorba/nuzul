package ma.nuzul.inventory.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import ma.nuzul.inventory.domain.CalendarNight;

/**
 * Test fake for {@link CalendarQueryPort}: seeded inventory and rate rows, read back one entry per night of the range
 * like the SQL's generate_series LEFT JOIN (a night with no row has null total/price/refundable and reserved 0).
 */
class InMemoryCalendarQuery implements CalendarQueryPort {

    private record Key(UUID roomTypeId, LocalDate night) {}

    private record Stock(int total, int reserved) {}

    private record Price(BigDecimal priceMad, boolean refundable) {}

    private final Map<Key, Stock> stock = new HashMap<>();
    private final Map<Key, Price> prices = new HashMap<>();
    int calls;

    void stock(UUID roomTypeId, LocalDate night, int total, int reserved) {
        stock.put(new Key(roomTypeId, night), new Stock(total, reserved));
    }

    void price(UUID roomTypeId, LocalDate night, String priceMad, boolean refundable) {
        prices.put(new Key(roomTypeId, night), new Price(new BigDecimal(priceMad), refundable));
    }

    @Override
    public List<CalendarNight> calendar(UUID roomTypeId, LocalDate from, LocalDate toExclusive) {
        calls++;
        return from.datesUntil(toExclusive)
                .map(night -> {
                    Stock s = stock.get(new Key(roomTypeId, night));
                    Price p = prices.get(new Key(roomTypeId, night));
                    return new CalendarNight(
                            night,
                            s == null ? null : s.total(),
                            s == null ? 0 : s.reserved(),
                            p == null ? null : p.priceMad(),
                            p == null ? null : p.refundable());
                })
                .toList();
    }
}
