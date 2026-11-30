package ma.nuzul.notification.adapter.out.mail;

import ma.nuzul.notification.application.NotificationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Binds and validates {@code app.notification.*} at startup (a bad value fails the boot, not the first send). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(NotificationProperties.class)
class NotificationConfig {}
