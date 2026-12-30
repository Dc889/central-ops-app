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

class DemoP4SeederTest {
    private record Write(String sql, List<Object> args) {}

    private static List<Write> seed() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        new DemoP4Seeder(jdbc, new JsonSupport(new ObjectMapper())).ensureP4Seed(3);
        return mockingDetails(jdbc).getInvocations().stream()
                .map(i -> Arrays.asList(i.getRawArguments()))
                .map(a -> new Write((String) a.getFirst(), Arrays.asList((Object[]) a.get(1))))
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
    void bastionCleanRuleMapsLevelToUppercase() {
        Write clean = seed().stream()
                .filter(w -> w.sql().contains("ops.log_clean_rule"))
                .findFirst()
                .orElseThrow();
        String joined = clean.sql() + clean.args().toString();
        assertThat(joined).contains("CR000001");
        assertThat(joined).contains("BASTION");
        assertThat(joined).containsIgnoringCase("level");
        assertThat(joined).contains("uppercase");
    }

    @Test
    void sequencesAreRaisedAndNeverLowered() {
        List<Write> sequences = seed().stream().filter(w -> w.sql().contains("ops.sys_sequence")).toList();
        assertThat(sequences).isNotEmpty().allSatisfy(w -> assertThat(w.sql()).contains("GREATEST"));
    }
}
