package ma.nuzul.catalog.application;

import java.util.List;

/** Out-port: distinct cities of active hotels, at most {@code limit}, in no particular order. */
public interface CityCatalogPort {

    List<String> activeCities(int limit);
}
