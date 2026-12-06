package ma.nuzul.catalog.adapter.out.persistence;

import java.util.Optional;
import java.util.UUID;
import ma.nuzul.catalog.RoomTypeLabel;
import ma.nuzul.catalog.RoomTypeLabels;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Answers {@link RoomTypeLabels} with one query joining the room type to its hotel, whatever the hotel's status. */
@Component
class RoomTypeLabelsAdapter implements RoomTypeLabels {

    private final RoomTypeJpaRepository repository;

    RoomTypeLabelsAdapter(RoomTypeJpaRepository repository) {
        this.repository = repository;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<RoomTypeLabel> find(UUID roomTypeId) {
        return repository.findLabel(roomTypeId);
    }
}
