package ma.nuzul.notification.application;

/** A rendered guest email: one subject line, and the same message as plain text and as HTML. */
public record RenderedEmail(String subject, String text, String html) {}
