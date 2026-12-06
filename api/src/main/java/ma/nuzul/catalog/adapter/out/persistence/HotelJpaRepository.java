package ma.nuzul.catalog.adapter.out.persistence;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.domain.HotelStatus;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Owner scope lives in the WHERE clause of every admin finder, never in a Java comparison after loading. The keyset
 * finders serve the search read API, which is not owner-scoped.
 */
interface HotelJpaRepository extends JpaRepository<HotelJpaEntity, UUID> {

    Optional<HotelJpaEntity> findByIdAndOwnerSub(UUID id, String ownerSub);

    Page<HotelJpaEntity> findAllByOwnerSub(String ownerSub, Pageable pageable);

    /* Keyset pages for HotelSnapshots (not owner-scoped: search reads every hotel). Ordered by the primary key, so
     * each page is an index range scan however deep the reindex is. */
    List<HotelJpaEntity> findByStatusOrderByIdAsc(HotelStatus status, Limit limit);

    List<HotelJpaEntity> findByStatusAndIdGreaterThanOrderByIdAsc(HotelStatus status, UUID afterId, Limit limit);

    /* Offset pages for SearchableRoomTypes.activeInCity (the degraded search). A List result runs no count query;
     * the id tie-break makes pages deterministic between hotels of the same name. */
    List<HotelJpaEntity> findByStatusAndCityOrderByNameAscIdAsc(HotelStatus status, String city, Pageable pageable);

    List<HotelJpaEntity> findByStatusAndCityAndStarsInOrderByNameAscIdAsc(
            HotelStatus status, String city, Collection<Short> stars, Pageable pageable);

    /* The public hotel page (story 4.3): not owner-scoped, ACTIVE only. */
    Optional<HotelJpaEntity> findByIdAndStatus(UUID id, HotelStatus status);

    /* Cities offered to guests (story 4.2): distinct, not owner-scoped, public data only. */
    @Query("SELECT DISTINCT h.city FROM HotelJpaEntity h WHERE h.status = :status")
    List<String> findDistinctCitiesByStatus(@Param("status") HotelStatus status, Limit limit);
}
