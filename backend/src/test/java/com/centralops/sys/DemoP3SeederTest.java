package com.centralops.sys;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockingDetails;

import com.centralops.common.JsonSupport;
import com.centralops.ticket.P3Json;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class DemoP3SeederTest {
    private record Write(String sql, List<Object> args) {}

    private static List<Write> seed() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        new DemoP3Seeder(jdbc, new P3Json(new JsonSupport(new ObjectMapper()))).ensureP3Seed(3);
        return mockingDetails(jdbc).getInvocations().stream()
                .map(i -> Arrays.asList(i.getRawArguments()))
                .map(a -> new Write((String) a.getFirst(), Arrays.asList((Object[]) a.get(1))))
                .toList();
    }

    private static List<Write> into(String table) {
        return seed().stream().filter(w -> w.sql().contains("INSERT INTO " + table + " (")).toList();
    }

    @Test
    void businessRowsAreInsertedOnlyWhenAbsent() {
        assertThat(seed())
                .filteredOn(w -> !w.sql().contains("ops.sys_sequence"))
                .isNotEmpty()
                .allSatisfy(w -> assertThat(w.sql())
                        .contains("INSERT INTO")
                        .contains("ON CONFLICT DO NOTHING"));
    }

    @Test
    void personsWaitForEntryWithoutAccount() {
        List<Write> persons = into("ops.cmdb_person");
        assertThat(persons).hasSize(5).allSatisfy(w -> assertThat(w.sql())
                .contains("'OUTSOURCE'")
                .contains("'WAIT_ENTRY'")
                .doesNotContainPattern("(?<!sponsor_)user_id"));
        assertThat(persons).extracting(w -> w.args().getFirst())
                .containsExactly("P000102", "P000103", "P000104", "P000105", "P000106");
    }

    @Test
    void sequencesAreRaisedAndNeverLowered() {
        List<Write> sequences = into("ops.sys_sequence");
        assertThat(sequences).allSatisfy(w -> assertThat(w.sql()).contains("GREATEST"));
        assertThat(sequences).extracting(w -> w.args().get(0) + "=" + w.args().get(1))
                .contains("flow=4", "sla=5", "catalog=6", "channel=3", "survey=3", "respondent=3", "trigger=2", "ticket=201");
    }
}
