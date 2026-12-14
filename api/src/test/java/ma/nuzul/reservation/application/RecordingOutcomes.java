package ma.nuzul.reservation.application;

import java.util.ArrayList;
import java.util.List;

/** Test double for {@link ReservationOutcomes}: records each outcome in order, e.g. "held", "replayed:CACHE". */
final class RecordingOutcomes implements ReservationOutcomes {

    final List<String> events = new ArrayList<>();

    @Override
    public void held() {
        events.add("held");
    }

    @Override
    public void soldOut() {
        events.add("soldOut");
    }

    @Override
    public void replayed(ReplaySource source) {
        events.add("replayed:" + source);
    }

    @Override
    public void confirmed() {
        events.add("confirmed");
    }

    @Override
    public void expired() {
        events.add("expired");
    }
}
