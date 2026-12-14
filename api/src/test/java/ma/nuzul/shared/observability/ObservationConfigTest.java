package ma.nuzul.shared.observability;

import static org.assertj.core.api.Assertions.assertThat;

import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;

/**
 * The traffic-only predicate (story 6.3). The regression: a dropped scheduled run still leaves a no-op observation in
 * scope, so its SQL (ShedLock's UPDATE, the relay's polls) saw "a current observation" and became root traces in
 * Tempo, one per poll.
 */
class ObservationConfigTest {

    private ObservationRegistry registry;

    @BeforeEach
    void registryWithThePredicate() {
        registry = ObservationRegistry.create();
        registry.observationConfig().observationHandler(context -> true);
        DefaultListableBeanFactory beans = new DefaultListableBeanFactory();
        beans.registerSingleton("observationRegistry", registry);
        registry.observationConfig()
                .observationPredicate(
                        new ObservationConfig().trafficOnly(beans.getBeanProvider(ObservationRegistry.class)));
    }

    @Test
    void sqlInsideADroppedScheduledRunIsDropped() {
        Observation run = Observation.start(ObservationConfig.SCHEDULED_TASK, registry);
        assertThat(run.isNoop()).isTrue();

        try (Observation.Scope ignored = run.openScope()) {
            assertThat(Observation.start("jdbc.query", registry).isNoop()).isTrue();
        }
    }

    @Test
    void sqlWithNothingAroundItIsDropped() {
        assertThat(Observation.start("jdbc.connection", registry).isNoop()).isTrue();
    }

    @Test
    void sqlInsideRealWorkIsKept() {
        Observation work = Observation.start("reservation.hold", registry);
        assertThat(work.isNoop()).isFalse();

        try (Observation.Scope ignored = work.openScope()) {
            assertThat(Observation.start("jdbc.query", registry).isNoop()).isFalse();
        } finally {
            work.stop();
        }
    }

    @Test
    void otherObservationsAreKept() {
        assertThat(Observation.start("spring.kafka.listener", registry).isNoop())
                .isFalse();
    }

    @Test
    void securityUnderADroppedActuatorRequestIsDropped() {
        Observation droppedRequest = Observation.start(ObservationConfig.SCHEDULED_TASK, registry);

        try (Observation.Scope ignored = droppedRequest.openScope()) {
            assertThat(Observation.start("spring.security.filterchains", registry)
                            .isNoop())
                    .isTrue();
        }
    }

    @Test
    void securityOfARealRequestIsKept() {
        Observation request = Observation.start("http.server.requests", registry);

        try (Observation.Scope ignored = request.openScope()) {
            assertThat(Observation.start("spring.security.filterchains", registry)
                            .isNoop())
                    .isFalse();
        } finally {
            request.stop();
        }
    }

    @Test
    void redisCommandsAreDropped() {
        assertThat(Observation.start(ObservationConfig.LETTUCE, registry).isNoop())
                .isTrue();
    }

    @Test
    void theRelaysKafkaSendUnderADroppedScheduledRunIsKept() {
        // OutboxRelay continues the request's trace on the Tracer, so the dropped run is still the current observation
        Observation run = Observation.start(ObservationConfig.SCHEDULED_TASK, registry);

        try (Observation.Scope ignored = run.openScope()) {
            assertThat(Observation.start("spring.kafka.template", registry).isNoop())
                    .isFalse();
        }
    }
}
