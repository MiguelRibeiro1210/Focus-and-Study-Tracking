package com.focusdesktop.application.port;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;

public interface BlockedDistractionReader {
    Map<LocalDate, Long> countByDay(Instant fromInclusive, Instant toExclusive, ZoneId zone);
}
