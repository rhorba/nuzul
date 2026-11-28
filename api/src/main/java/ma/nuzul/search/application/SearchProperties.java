package ma.nuzul.search.application;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.hibernate.validator.constraints.time.DurationMin;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * {@code app.search.*} (stories 3.2, 3.3).
 *
 * @param alias the name searches and live writes use; the concrete indices behind it are {@code <alias>-<timestamp>}
 * @param bootstrapEnabled create the index and alias at startup when they are missing
 * @param queryTimeout longest a public search waits for Elasticsearch before serving from Postgres instead; shorter
 *     than the client-wide socket timeout the indexer uses
 */
@Validated
@ConfigurationProperties("app.search")
public record SearchProperties(
        @DefaultValue("hotels") @NotBlank String alias,
        @DefaultValue("true") boolean bootstrapEnabled,

        @DefaultValue("1s") @NotNull @DurationMin(millis = 1)
        Duration queryTimeout) {}
