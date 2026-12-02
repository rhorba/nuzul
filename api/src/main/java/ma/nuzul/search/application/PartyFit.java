package ma.nuzul.search.application;

/** The party rule search and the hotel page share: a party splits over {@code rooms} rooms of one room type. */
final class PartyFit {

    private PartyFit() {}

    /** True when {@code capacity * rooms >= guests} (in long, so it never overflows). */
    static boolean fits(int capacity, int rooms, int guests) {
        return (long) capacity * rooms >= guests;
    }
}
