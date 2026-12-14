package ma.nuzul.shared.observability;

import static ma.nuzul.inventory.ReserveFixtures.night;
import static ma.nuzul.support.AdminApi.guest;
import static ma.nuzul.support.AdminApi.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.data.SpanData;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import ma.nuzul.inventory.ReserveFixtures;
import ma.nuzul.shared.outbox.OutboxRelayDriver;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Story 6.3 (system design "Observability"): one hold request is ONE trace, from the HTTP request through its SQL and
 * the outbox, across the relay's later Kafka publish, to the notification consumer. The relay runs from a scheduled
 * job long after the request, so the link is the traceparent stored on the outbox row.
 *
 * <p>Own context (tracing on, spans kept in memory). The relay is driven by hand and the notification listener
 * started for the class, as in NotificationOutboxIT.
 */
@Import({TestcontainersConfiguration.class, TraceContinuityIT.Spans.class})
@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureTracing
@AutoConfigureMetrics
@Timeout(120)
class TraceContinuityIT {

    private static final String CONSUMER = "notification";

    @TestConfiguration(proxyBeanMethods = false)
    static class Spans {
        @Bean
        InMemorySpanExporter inMemorySpanExporter() {
            return InMemorySpanExporter.create();
        }
    }

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    InMemorySpanExporter spans;

    @Autowired
    ApplicationContext context;

    @BeforeAll
    static void startListener(@Autowired KafkaListenerEndpointRegistry registry) {
        registry.getListenerContainer(CONSUMER).start();
    }

    @AfterAll
    static void stopListener(@Autowired KafkaListenerEndpointRegistry registry) {
        registry.getListenerContainer(CONSUMER).stop();
    }

    @BeforeEach
    void clearSpans() {
        spans.reset();
    }

    private UUID roomType() {
        var fx = new ReserveFixtures(jdbc);
        UUID rt = fx.roomType("owner-" + UUID.randomUUID());
        fx.inventory(rt, night(0), 5, 0);
        fx.rate(rt, night(0), "700.00");
        return rt;
    }

    private List<SpanData> trace(String traceId) {
        return spans.getFinishedSpanItems().stream()
                .filter(s -> s.getTraceId().equals(traceId))
                .toList();
    }

    @Test
    void aHoldIsOneTraceFromTheRequestToTheConsumer() throws Exception {
        UUID rt = roomType();
        String body = """
                {"roomTypeId":"%s","checkIn":"%s","checkOut":"%s","rooms":1}
                """.formatted(rt, night(0), night(1));

        mvc.perform(json(post("/api/v1/reservations"), body)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .with(guest("guest-" + UUID.randomUUID())))
                .andExpect(status().isCreated());

        SpanData request = await().atMost(Duration.ofSeconds(30))
                .until(
                        () -> spans.getFinishedSpanItems().stream()
                                .filter(s -> s.getKind() == SpanKind.SERVER)
                                .filter(s -> s.getName().contains("/api/v1/reservations"))
                                .findFirst()
                                .orElse(null),
                        s -> s != null);
        String traceId = request.getTraceId();

        // The request's SQL is in the trace, as statements without bind values
        assertThat(trace(traceId))
                .anySatisfy(s -> assertThat(s.getKind()).isEqualTo(SpanKind.CLIENT))
                .noneSatisfy(s -> assertThat(s.getAttributes().toString()).contains("@guest.test"));

        // The outbox row carries the request's trace
        String traceParent = jdbc.queryForObject(
                "SELECT trace_parent FROM outbox_event e JOIN reservation r ON r.id = e.aggregate_id"
                        + " WHERE r.room_type_id = ?",
                String.class,
                rt);
        assertThat(traceParent).contains(traceId);

        new OutboxRelayDriver(context).relayOnce();

        await().atMost(Duration.ofSeconds(60))
                .untilAsserted(() -> assertThat(trace(traceId))
                        .anySatisfy(s -> assertThat(s.getName()).isEqualTo("outbox relay"))
                        .anySatisfy(s -> assertThat(s.getKind()).isEqualTo(SpanKind.PRODUCER))
                        .anySatisfy(s -> assertThat(s.getKind()).isEqualTo(SpanKind.CONSUMER)));
    }

    @Test
    void actuatorCallsAreNotTraced() throws Exception {
        mvc.perform(get("/actuator/health")).andExpect(status().isOk());
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isOk());

        assertThat(spans.getFinishedSpanItems())
                .noneSatisfy(s -> assertThat(s.getName()).contains("actuator"));
    }
}
