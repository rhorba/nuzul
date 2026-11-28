package ma.nuzul.search.adapter.out.elasticsearch;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.json.jackson.Jackson3JsonpMapper;
import co.elastic.clients.transport.rest5_client.Rest5ClientTransport;
import co.elastic.clients.transport.rest5_client.low_level.Rest5Client;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URISyntaxException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import ma.nuzul.search.application.SearchCriteria;
import ma.nuzul.search.application.SearchUnavailableException;
import org.apache.hc.core5.http.HttpHost;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** Story 3.3: the search query's own timeout, and which months a stay's max-price pre-filter looks at. */
class ElasticsearchHotelSearchQueryTest {

    private final CountDownLatch release = new CountDownLatch(1);
    private final ExecutorService handlers = Executors.newCachedThreadPool();
    private HttpServer server;
    private Rest5Client lowLevel;

    @AfterEach
    void stop() throws IOException {
        release.countDown();
        if (lowLevel != null) {
            lowLevel.close();
        }
        if (server != null) {
            server.stop(0);
        }
        handlers.shutdownNow();
    }

    @Test
    @Timeout(10)
    void aClusterThatNeverAnswersIsCutAtTheQueryTimeoutAsAnOutage() throws IOException, URISyntaxException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(handlers);
        server.createContext("/", exchange -> {
            try {
                release.await(10, TimeUnit.SECONDS); // hangs: never answers while the test runs
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.close();
        });
        server.start();
        lowLevel = Rest5Client.builder(HttpHost.create(
                        "http://127.0.0.1:" + server.getAddress().getPort()))
                .build();
        var client = new ElasticsearchClient(new Rest5ClientTransport(lowLevel, new Jackson3JsonpMapper()));
        var query = new ElasticsearchHotelSearchQuery(client, "hotels", Duration.ofMillis(300));

        long start = System.nanoTime();
        assertThatThrownBy(() -> query.search(criteria(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 12))))
                .isInstanceOf(SearchUnavailableException.class);
        long elapsedMillis = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);

        assertThat(elapsedMillis).isBetween(250L, 3_000L);
    }

    @Test
    void stayMonthsAreTheMonthsOfTheNightsNotOfTheDepartureDay() {
        assertThat(ElasticsearchHotelSearchQuery.stayMonths(
                        criteria(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 12))))
                .containsExactly(YearMonth.of(2026, 12));
        // Departure on the 1st: the last night is still in December.
        assertThat(ElasticsearchHotelSearchQuery.stayMonths(
                        criteria(LocalDate.of(2026, 12, 20), LocalDate.of(2027, 1, 1))))
                .containsExactly(YearMonth.of(2026, 12));
        assertThat(ElasticsearchHotelSearchQuery.stayMonths(
                        criteria(LocalDate.of(2027, 1, 31), LocalDate.of(2027, 2, 10))))
                .containsExactly(YearMonth.of(2027, 1), YearMonth.of(2027, 2));
    }

    private static SearchCriteria criteria(LocalDate checkIn, LocalDate checkOut) {
        return new SearchCriteria("Marrakech", checkIn, checkOut, 2, 1, null, null, Set.of(), Set.of(), 0, 20);
    }
}
