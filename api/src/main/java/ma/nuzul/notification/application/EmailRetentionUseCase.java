package ma.nuzul.notification.application;

/** In-port: delete the guest emails kept past {@code app.notification.retention} (nightly job). */
public interface EmailRetentionUseCase {

    /** @return the rows deleted */
    int deleteExpired();
}
