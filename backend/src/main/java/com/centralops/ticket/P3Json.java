package com.centralops.ticket;

import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.core.type.TypeReference;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.postgresql.util.PGobject;
import org.springframework.stereotype.Component;

@Component
public class P3Json {
    private final JsonSupport json;

    public P3Json(JsonSupport json) {
        this.json = json;
    }

    public PGobject jsonb(Object value) {
        return json.jsonb(value);
    }

    public Map<String, Object> map(Object raw) {
        return new LinkedHashMap<>(json.map(raw));
    }

    public List<Map<String, Object>> mapList(Object raw) {
        return new ArrayList<>(json.mapList(raw));
    }

    public List<String> stringList(Object raw) {
        return new ArrayList<>(json.stringList(raw));
    }

    public <T> T read(Object raw, TypeReference<T> type) {
        return json.read(raw, type);
    }

    public String write(Object value) {
        return json.write(value);
    }
}
