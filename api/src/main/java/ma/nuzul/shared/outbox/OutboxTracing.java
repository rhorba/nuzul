package ma.nuzul.shared.outbox;

import io.micrometer.tracing.Span;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Carries a request's trace across the outbox (story 6.3, system design "Observability": one trace from HTTP through
 * SQL and the Kafka publish to the consumer). The outbox relay publishes from a scheduled job, long after the request
 * committed, so the trace context cannot flow in memory: {@link JdbcOutbox} stores the request's W3C
 * {@code traceparent} on the row, and {@link OutboxRelay} reopens it around the send. Spring Kafka's producer
 * observation then puts it into the record headers and the listener observation continues it on the consumer.
 *
 * <p>Without tracing on the classpath, or for rows stored without a trace, both ends do nothing: tracing never
 * changes what is published or whether it is.
 */
@Component
class OutboxTracing {

    static final String TRACEPARENT = "traceparent";
    static final String RELAY_SPAN = "outbox relay";

    /** No tracing: stores nothing, sends unwrapped (unit tests). */
    static final OutboxTracing NONE = new OutboxTracing((Tracer) null, (Propagator) null);

    private final Tracer tracer;
    private final Propagator propagator;

    @Autowired
    OutboxTracing(ObjectProvider<Tracer> tracer, ObjectProvider<Propagator> propagator) {
        this(tracer.getIfAvailable(), propagator.getIfAvailable());
    }

    OutboxTracing(Tracer tracer, Propagator propagator) {
        this.tracer = tracer;
        this.propagator = propagator;
    }

    /** The current span's W3C traceparent, or null when no span is active or tracing is absent. */
    String currentTraceParent() {
        if (tracer == null || propagator == null) {
            return null;
        }
        Span span = tracer.currentSpan();
        if (span == null) {
            return null;
        }
        Map<String, String> carrier = new HashMap<>();
        propagator.inject(span.context(), carrier, Map::put);
        return carrier.get(TRACEPARENT);
    }

    /** Runs {@code send} in a span that continues {@code traceParent}'s trace; runs it plainly when there is none. */
    void inTrace(String traceParent, String eventType, Send send)
            throws InterruptedException, ExecutionException, TimeoutException {
        if (tracer == null || propagator == null || traceParent == null) {
            send.run();
            return;
        }
        Span span = propagator
                .extract(Map.of(TRACEPARENT, traceParent), Map::get)
                .name(RELAY_SPAN)
                .tag("event.type", eventType)
                .start();
        try (Tracer.SpanInScope scope = tracer.withSpan(span)) {
            send.run();
        } catch (InterruptedException | ExecutionException | TimeoutException | RuntimeException e) {
            span.error(e);
            throw e;
        } finally {
            span.end();
        }
    }

    @FunctionalInterface
    interface Send {
        void run() throws InterruptedException, ExecutionException, TimeoutException;
    }
}
