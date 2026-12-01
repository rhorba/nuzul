package ma.nuzul.catalog.application;

import java.util.List;

/** In-port (story 4.2): the cities a guest can search, i.e. those with at least one active hotel. Public data. */
public interface ListCitiesUseCase {

    /** Distinct city names as stored (the search API matches them exactly), in French alphabetical order. */
    List<String> activeCities();
}
