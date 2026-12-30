package com.centralops.sys;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockingDetails;

import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class DemoP5SeederTest {
    private record Write(String sql) {}

    private static List<Write> seed() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        new DemoP5Seeder(jdbc, new JsonSupport(new ObjectMapper())).ensureP5Seed(3);
        return mockingDetails(jdbc).getInvocations().stream()
                .map(i -> Arrays.asList(i.getRawArguments()))
                .filter(a -> !a.isEmpty() && a.getFirst() instanceof String)
                .map(a -> new Write((String) a.getFirst()))
                .toList();
    }

    @Test
    void businessRowsAreInsertedOnlyWhenAbsent() {
        assertThat(seed())
                .filteredOn(w -> w.sql().contains("INSERT INTO") && !w.sql().contains("ops.sys_sequence"))
                .isNotEmpty()
                .allSatisfy(w -> assertThat(w.sql()).contains("ON CONFLICT DO NOTHING"));
    }

    @Test
    void seedsVisGwAndRptAnchors() {
        List<Write> writes = seed();
        assertThat(writes).anySatisfy(w -> assertThat(w.sql()).contains("ops.vis_datasource"));
        assertThat(writes).anySatisfy(w -> assertThat(w.sql()).contains("ops.gw_api"));
        assertThat(writes).anySatisfy(w -> assertThat(w.sql()).contains("ops.rpt_folder"));
        assertThat(writes).anySatisfy(w -> assertThat(w.sql()).contains("ops.vis_cockpit"));
    }

    @Test
    void sequencesAreRaisedAndNeverLowered() {
        List<Write> sequences = seed().stream().filter(w -> w.sql().contains("ops.sys_sequence")).toList();
        assertThat(sequences).isNotEmpty().allSatisfy(w -> assertThat(w.sql()).contains("GREATEST"));
    }
}
