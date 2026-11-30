package ma.nuzul.notification.application;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.hibernate.validator.constraints.time.DurationMin;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * {@code app.notification.*} (story 3.4): the guest email sender. {@code app.notification.sender.enabled} and
 * {@code app.notification.listener.enabled} are read by the job's and the listener's conditions, not here.
 *
 * @param from the From address of every guest email
 * @param interval pause between two sender runs (fixed delay)
 * @param batchSize most rows one run handles
 * @param maxAttempts failures after which a row is parked as FAILED
 * @param runBudget a run starts no new send after this long (the job checks it fits inside its lock)
 * @param retention how long SENT and SKIPPED rows are kept
 * @param retentionCron when the nightly retention delete runs
 */
@Validated
@ConfigurationProperties("app.notification")
public record NotificationProperties(
        @DefaultValue("no-reply@nuzul.local") @NotBlank @Email
        String from,

        @DefaultValue("PT5S") @NotNull @DurationMin(millis = 1)
        Duration interval,

        @DefaultValue("50") @Min(1) int batchSize,
        @DefaultValue("8") @Min(1) int maxAttempts,

        @DefaultValue("PT30S") @NotNull @DurationMin(millis = 1)
        Duration runBudget,

        @DefaultValue("P7D") @NotNull @DurationMin(millis = 0)
        Duration retention,

        @DefaultValue("0 45 3 * * *") @NotBlank String retentionCron) {}
