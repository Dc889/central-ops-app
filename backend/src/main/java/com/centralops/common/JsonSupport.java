package com.centralops.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.postgresql.util.PGobject;
import org.springframework.stereotype.Component;

@Component
public class JsonSupport {
    private final ObjectMapper mapper;

    public JsonSupport(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public PGobject jsonb(Object value) {
        try {
            PGobject obj = new PGobject();
            obj.setType("jsonb");
            obj.setValue(value == null ? null : mapper.writeValueAsString(value));
            return obj;
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    public <T> T read(Object raw, TypeReference<T> type) {
        if (raw instanceof PGobject pg) {
            raw = pg.getValue();
        }
        if (raw == null) {
            return null;
        }
        try {
            if (raw instanceof String s) {
                return mapper.readValue(s, type);
            }
            return mapper.convertValue(raw, type);
        } catch (IllegalArgumentException | JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }

    public List<String> stringList(Object raw) {
        List<String> list = read(raw, new TypeReference<>() {});
        return list == null ? List.of() : list;
    }

    public List<Map<String, Object>> mapList(Object raw) {
        List<Map<String, Object>> list = read(raw, new TypeReference<>() {});
        return list == null ? List.of() : list;
    }

    public Map<String, Object> map(Object raw) {
        Map<String, Object> map = read(raw, new TypeReference<>() {});
        return map == null ? Map.of() : map;
    }

    public String write(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
