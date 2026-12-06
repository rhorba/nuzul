package ma.nuzul.search;

import org.springframework.boot.data.redis.autoconfigure.DataRedisConnectionDetails;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/**
 * Story 4.3, fail-open: every {@link HotelPageCacheIT} test with Redis unreachable (a closed local port). Each cache
 * read and write fails fast and is treated as a miss, so the page comes from Postgres with a 200.
 */
@Import(HotelPageCacheRedisDownIT.UnreachableRedis.class)
class HotelPageCacheRedisDownIT extends HotelPageCacheIT {

    /** Wins over the Testcontainers service connection (a property would not: connection details take precedence). */
    @TestConfiguration(proxyBeanMethods = false)
    static class UnreachableRedis {
        @Bean
        @Primary
        DataRedisConnectionDetails unreachableRedis() {
            return new DataRedisConnectionDetails() {
                @Override
                public Standalone getStandalone() {
                    return Standalone.of("localhost", 1);
                }
            };
        }
    }

    @Override
    boolean redisUp() {
        return false;
    }
}
