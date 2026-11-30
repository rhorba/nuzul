package ma.nuzul.notification.application;

/** In-port: send the guest emails that are due, one batch per call (the scheduled job, or a test driving it). */
public interface SendGuestEmailsUseCase {

    /** Why a run ended. */
    enum Stop {
        /** No due row was left. */
        DRAINED,
        /** batch-size rows were handled; the rest wait for the next run. */
        BATCH,
        /** The run budget was spent; the rest wait for the next run. */
        BUDGET
    }

    /** What one run did, by outcome. */
    record SendResult(int sent, int skipped, int retried, int failed, Stop stop) {}

    SendResult sendDue();
}
