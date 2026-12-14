package ma.nuzul;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureMetrics // tests export no metrics by default; story 6.3 checks the real Prometheus scrape
class NuzulApiApplicationTests {

    @Autowired
    MockMvc mvc;

    @Test
    void healthIsPublicAndUp() throws Exception {
        mvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    /** Story 6.3: scrapable without a token; the alert and dashboard series exist before the first booking. */
    @Test
    void prometheusIsScrapableWithTheBookingSeries() throws Exception {
        mvc.perform(get("/api/v1/anything")).andExpect(status().isUnauthorized()); // API traffic for the histogram

        mvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("reservations_held_total{application=\"nuzul-api\"} 0.0")))
                .andExpect(content().string(containsString("reservations_confirmed_total")))
                .andExpect(content().string(containsString("reservation_sold_out_total")))
                .andExpect(content().string(containsString("holds_expired_total")))
                .andExpect(content()
                        .string(containsString(
                                "idempotency_replays_total{application=\"nuzul-api\",source=\"cache\"}")))
                .andExpect(content().string(containsString("outbox_lag_seconds")))
                .andExpect(content().string(containsString("notifications_failed")))
                .andExpect(content().string(containsString("http_server_requests_seconds_bucket")))
                // ObservationConfig: probes and scrapes are not API traffic
                .andExpect(content().string(not(containsString("uri=\"/actuator"))));
    }

    @Test
    void otherActuatorEndpointsStayClosed() throws Exception {
        mvc.perform(get("/actuator/modulith")).andExpect(status().isUnauthorized());
    }

    @Test
    void apiRequiresAuthentication() throws Exception {
        mvc.perform(get("/api/v1/anything")).andExpect(status().isUnauthorized());
    }
}
