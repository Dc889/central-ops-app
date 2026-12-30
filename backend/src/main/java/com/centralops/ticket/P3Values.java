package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** P3 演示常量与校验辅助，行为对齐 mock/data/p3.mjs。 */
public final class P3Values {
    private P3Values() {}

    public static final List<Map<String, Object>> ENTRY_STAGES = List.of(
            stage("BG_CHECK", "背景核查", 1, "ROLE", "R2"),
            stage("INTERVIEW", "面试", 2, "SPONSOR", null),
            stage("TRAINING", "安全培训", 3, "USER", "train01"),
            stage("ENTRY_CHECK", "入场", 4, "ROLE", "R3"));

    public static final List<Map<String, Object>> ENTRY_MATERIALS = List.of(
            material("MD01", "身份证明", "BG_CHECK", true, "ON_SUBMIT"),
            material("MD02", "背景核查授权书", "BG_CHECK", true, "ON_SUBMIT"),
            material("MD03", "无犯罪记录证明", "BG_CHECK", true, "ON_SUBMIT"),
            material("MD04", "学历证明", "ENTRY_CHECK", true, "ON_PASS"),
            material("MD05", "保密承诺书", "ENTRY_CHECK", true, "ON_PASS"),
            material("MD06", "体检报告", "ENTRY_CHECK", false, "ON_PASS"));

    public static final List<Map<String, Object>> REQUEST_STAGES = List.of(
            stage("ACCEPT", "受理", 1, "ROLE", "R5"),
            stage("HANDLE", "办理", 2, "INHERIT", null),
            stage("APPLICANT_CLOSE", "确认关闭", 3, "APPLICANT", null));

    public static final Map<String, List<String>> STAGE_POOL = Map.of(
            "BG_CHECK", List.of("admin01", "desk01"),
            "INTERVIEW", List.of("admin01", "ops01"),
            "TRAINING", List.of("admin01", "ops03"),
            "ENTRY_CHECK", List.of("admin01", "desk01"),
            "EXTRA", List.of("admin01"),
            "ACCEPT", List.of("desk01", "ops01", "admin01"),
            "HANDLE", List.of("desk01", "ops01", "admin01"),
            "APPLICANT_CLOSE", List.of());

    public static final List<Map<String, Object>> PERSONS = List.of(
            person("P000102", "周宁", "admin01"),
            person("P000103", "吴桐", "admin01"),
            person("P000104", "郑岚", "ops01"),
            person("P000105", "冯川", "ops03"),
            person("P000106", "蒋黎", "admin01"));

    public static final Map<String, String> PERSON_ACCOUNT = Map.of("P000102", "apply01");

    public static final Map<String, String> EXTRA_NAMES = Map.of(
            "apply01", "许安",
            "admin02", "沈舟",
            "train01", "唐宁",
            "sponsor01", "顾言",
            "audit01", "苏晴",
            "audit02", "陆晨",
            "super01", "韩松");

    public static final List<Map<String, Object>> CATALOG_TEMPLATES = List.of(
            Map.of("template_id", "TPL01", "name", "标准驻场入场", "description", "核心业务系统驻场人员入场申请"),
            Map.of("template_id", "TPL02", "name", "临时入场", "description", "短期驻场人员入场申请"),
            Map.of("template_id", "TPL03", "name", "核心区域入场", "description", "核心区域作业人员入场申请"));

    public static final Set<String> TERMINAL = Set.of("CLOSED", "WITHDRAWN", "TERMINATED");

    public static Map<String, Object> stage(String kind, String name, int seq, String handlerType, String handlerRef) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stage_kind", kind);
        m.put("stage_name", name);
        m.put("seq", seq);
        m.put("handler_type", handlerType);
        m.put("handler_ref", handlerRef);
        m.put("approve_mode", "SINGLE");
        m.put("handlers", List.of());
        return m;
    }

    public static Map<String, Object> material(String id, String name, String stage, boolean required, String timing) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("material_def_id", id);
        m.put("name", name);
        m.put("required_stage", stage);
        m.put("required", required);
        m.put("check_timing", timing);
        return m;
    }

    public static Map<String, Object> person(String id, String name, String sponsor) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("person_id", id);
        m.put("name", name);
        m.put("sponsor_user_id", sponsor);
        return m;
    }

    public static String personName(String personId) {
        if (personId == null) {
            return null;
        }
        for (Map<String, Object> p : PERSONS) {
            if (personId.equals(p.get("person_id"))) {
                return (String) p.get("name");
            }
        }
        return null;
    }

    public static boolean knownPerson(String personId) {
        return personName(personId) != null;
    }

    public static List<String> candidatesFor(String stageKind) {
        List<String> pool = STAGE_POOL.get(stageKind);
        return pool == null ? new ArrayList<>() : new ArrayList<>(pool);
    }

    public static void requireInt(Object value, String field, String msg) {
        if (!(value instanceof Integer) && !(value instanceof Long)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, field, msg);
        }
    }

    public static int asInt(Object value) {
        return ((Number) value).intValue();
    }

    public static String text(Object value) {
        return value == null ? null : String.valueOf(value).trim();
    }

    public static boolean isInt(Object value) {
        return value instanceof Integer || value instanceof Long;
    }

    public static void invalid(String field, String msg) {
        throw new ApiException(ErrorCode.VALIDATION_FAILED, field, msg);
    }

    public static void conflict(ErrorCode code, String msg) {
        throw new ApiException(code, msg);
    }

    @SuppressWarnings("unchecked")
    public static List<Map<String, Object>> copyMaps(List<?> src) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (src == null) {
            return out;
        }
        for (Object o : src) {
            out.add(new LinkedHashMap<>((Map<String, Object>) o));
        }
        return out;
    }
}
