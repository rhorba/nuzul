package ma.nuzul.catalog.application;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.domain.HotelPhoto;

/**
 * Test fake for {@link HotelPhotoRepositoryPort}, with the cap and the UNIQUE key of the real table, checked in the
 * same order as JdbcHotelPhotoRepository: duplicate key first, then the cap.
 */
class InMemoryHotelPhotoRepository implements HotelPhotoRepositoryPort {

    final Map<UUID, HotelPhoto> rows = new LinkedHashMap<>();

    /** Simulates a concurrent writer: the next insert reports this instead of inserting. */
    InsertOutcome nextOutcome;

    /** Simulates a database outage: the next insert throws this. */
    RuntimeException nextFailure;

    /** With {@link #nextFailure}: the row is stored before the failure is thrown (COMMIT done, acknowledgement lost). */
    boolean insertBeforeFailing;

    /** With {@link #nextFailure}: every existsByKey after the failed insert throws this (the outage persists). */
    RuntimeException existsFailureAfterInsertFailure;

    private RuntimeException existsFailure;

    @Override
    public int countByHotel(UUID hotelId) {
        return (int)
                rows.values().stream().filter(p -> p.hotelId().equals(hotelId)).count();
    }

    @Override
    public boolean existsByKey(String objectKey) {
        if (existsFailure != null) {
            throw existsFailure;
        }
        return rows.values().stream().anyMatch(p -> p.objectKey().equals(objectKey));
    }

    @Override
    public List<HotelPhoto> findAllByHotel(UUID hotelId) {
        return rows.values().stream()
                .filter(p -> p.hotelId().equals(hotelId))
                .sorted(Comparator.comparing(HotelPhoto::createdAt).thenComparing(HotelPhoto::id))
                .toList();
    }

    @Override
    public Optional<HotelPhoto> findByIdAndHotel(UUID id, UUID hotelId) {
        return Optional.ofNullable(rows.get(id)).filter(p -> p.hotelId().equals(hotelId));
    }

    @Override
    public InsertOutcome insertWithinCap(HotelPhoto photo, int maxPerHotel) {
        if (nextFailure != null) {
            RuntimeException failure = nextFailure;
            nextFailure = null;
            if (insertBeforeFailing) {
                rows.put(photo.id(), photo);
            }
            existsFailure = existsFailureAfterInsertFailure;
            throw failure;
        }
        if (nextOutcome != null) {
            InsertOutcome outcome = nextOutcome;
            nextOutcome = null;
            return outcome;
        }
        if (existsByKey(photo.objectKey())) {
            return InsertOutcome.DUPLICATE_KEY;
        }
        if (countByHotel(photo.hotelId()) >= maxPerHotel) {
            return InsertOutcome.CAP_REACHED;
        }
        rows.put(photo.id(), photo);
        return InsertOutcome.INSERTED;
    }

    @Override
    public boolean delete(UUID id, UUID hotelId) {
        return findByIdAndHotel(id, hotelId).map(p -> rows.remove(id) != null).orElse(false);
    }
}
