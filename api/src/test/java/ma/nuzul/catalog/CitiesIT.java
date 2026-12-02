package ma.nuzul.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.List;
import java.util.UUID;
import ma.nuzul.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Story 4.2: GET /api/v1/cities, anonymous, against real Postgres. Each test uses its own fresh city names, so other
 * tests' hotels in the shared database only add entries the assertions ignore.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class CitiesIT {

    private static final String CITIES = "/api/v1/cities";

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private final String suffix = UUID.randomUUID().toString().substring(0, 8);

    private void hotel(String city, String status) {
        jdbc.update("""
                INSERT INTO hotel (id, owner_sub, name, city, stars, amenities, lat, lon, status)
                VALUES (?, 'owner-cities', 'Riad', ?, 3, '{wifi}', 31.629500, -7.981100, ?)
                """, UUID.randomUUID(), city, status);
    }

    private List<String> cities() throws Exception {
        String body = mvc.perform(get(CITIES))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
        return JsonPath.read(body, "$.cities");
    }

    @Test
    void anonymousGetListsEachActiveCityOnceInFrenchOrder() throws Exception {
        String fes = "Fès-" + suffix;
        String essaouira = "Essaouira-" + suffix;
        String tanger = "Tanger-" + suffix;
        hotel(tanger, "ACTIVE");
        hotel(fes, "ACTIVE");
        hotel(fes, "ACTIVE");
        hotel(essaouira, "ACTIVE");

        List<String> cities = cities();

        assertThat(cities.stream().filter(c -> c.endsWith(suffix)).toList()).containsExactly(essaouira, fes, tanger);
    }

    @Test
    void aCityWithOnlyInactiveHotelsIsNotListed() throws Exception {
        String closed = "Closed-" + suffix;
        String mixed = "Mixed-" + suffix;
        hotel(closed, "INACTIVE");
        hotel(mixed, "INACTIVE");
        hotel(mixed, "ACTIVE");

        assertThat(cities()).contains(mixed).doesNotContain(closed);
    }

    @Test
    void responseIsPubliclyCacheableForFiveMinutes() throws Exception {
        mvc.perform(get(CITIES))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "max-age=300, public"));
        mvc.perform(head(CITIES)).andExpect(status().isOk());
    }

    @Test
    void otherMethodsStayClosedToAnonymousCallers() throws Exception {
        mvc.perform(post(CITIES)).andExpect(status().isUnauthorized());
    }
}
