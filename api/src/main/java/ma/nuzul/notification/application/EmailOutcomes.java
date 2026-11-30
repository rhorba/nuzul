package ma.nuzul.notification.application;

import ma.nuzul.notification.domain.EmailKind;
import ma.nuzul.notification.domain.EmailOutcome;

/** Out-port: counts what the sender did with each email (metrics). Called after the row's new state commits. */
public interface EmailOutcomes {

    void record(EmailKind kind, EmailOutcome outcome);
}
