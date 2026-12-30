package com.centralops.workbench;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class WorkbenchTablesServiceTest {
    private WorkbenchTablesService service;

    @BeforeEach
    void setUp() throws Exception {
        service = new WorkbenchTablesService(new JsonSupport(new ObjectMapper()));
        service.load();
    }

    @Test
    void loadsGatewayUsageAndTicketDates() {
        Map<String, Object> usage = service.getTable("/gateway", "usage");
        assertNotNull(usage);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rows = (List<Map<String, Object>>) usage.get("rows");
        assertTrue(rows.size() >= 5);
        assertEquals(rows.size(), ((Number) usage.get("total")).intValue());

        Map<String, Object> tickets = service.getTable("/service/entry", "tickets");
        assertNotNull(tickets);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> ticketRows = (List<Map<String, Object>>) tickets.get("rows");
        String today = LocalDate.now(ZoneOffset.ofHours(8)).toString();
        assertTrue(String.valueOf(ticketRows.getFirst().get("提交时间")).startsWith(today));
    }
}
