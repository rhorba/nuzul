package ma.nuzul;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/**
 * Story 4.2: the API contract the SPA's TypeScript types are generated from ({@code web/openapi/nuzul-api.json},
 * openapi-typescript). Fails when the live springdoc spec differs from the committed snapshot, so an API change
 * cannot reach the SPA unnoticed. To accept a change, regenerate and commit:
 * {@code ./mvnw verify -Dtest=NoSuchTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=OpenApiSnapshotIT
 * -Dopenapi.write=true}, then {@code npm run api:types} in {@code web/}.
 *
 * <p>Normalised before comparing: object keys sorted, {@code servers} dropped (it carries the random test port),
 * {@code operationId} dropped (springdoc numbers clashing method names, e.g. {@code list_2}, by bean order, which is
 * not stable; the SPA types address operations by path and method), LF line endings.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class OpenApiSnapshotIT {

    static final Path SNAPSHOT = Path.of("..", "web", "openapi", "nuzul-api.json");

    private static final JsonMapper JSON =
            JsonMapper.builder().enable(SerializationFeature.INDENT_OUTPUT).build();

    @Autowired
    MockMvc mvc;

    @Test
    void committedSnapshotMatchesTheLiveSpec() throws Exception {
        String live = normalise(mvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString(StandardCharsets.UTF_8));

        if (Boolean.getBoolean("openapi.write")) {
            Files.createDirectories(SNAPSHOT.getParent());
            Files.writeString(SNAPSHOT, live, StandardCharsets.UTF_8);
        }

        assertThat(SNAPSHOT)
                .as("missing %s: run with -Dopenapi.write=true", SNAPSHOT)
                .exists();
        assertThat(read(SNAPSHOT))
                .as("The API spec changed. Regenerate with -Dopenapi.write=true (see class Javadoc), run "
                        + "`npm run api:types` in web/, and commit both.")
                .isEqualTo(live);
    }

    private static String read(Path path) throws IOException {
        return Files.readString(path, StandardCharsets.UTF_8).replace("\r\n", "\n");
    }

    static String normalise(String spec) {
        JsonNode root = JSON.readTree(spec);
        if (root instanceof ObjectNode object) {
            object.remove("servers");
        }
        return JSON.writeValueAsString(sorted(root)).replace("\r\n", "\n") + "\n";
    }

    /**
     * A copy with every object's keys in alphabetical order and no {@code operationId} (arrays keep their order: it is
     * meaningful).
     */
    private static JsonNode sorted(JsonNode node) {
        if (node.isObject()) {
            Map<String, JsonNode> fields = new TreeMap<>();
            node.properties().forEach(e -> {
                if (!"operationId".equals(e.getKey())) {
                    fields.put(e.getKey(), sorted(e.getValue()));
                }
            });
            ObjectNode copy = JsonNodeFactory.instance.objectNode();
            fields.forEach(copy::set);
            return copy;
        }
        if (node.isArray()) {
            var copy = JsonNodeFactory.instance.arrayNode();
            node.forEach(child -> copy.add(sorted(child)));
            return copy;
        }
        return node;
    }
}
