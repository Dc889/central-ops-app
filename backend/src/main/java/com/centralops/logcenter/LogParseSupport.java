package com.centralops.logcenter;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/** 日志样例解析与字段映射（含堡垒机 level 转大写、缺失留空）。 */
public final class LogParseSupport {
    private static final Pattern NAMED_GROUP = Pattern.compile("\\(\\?<([A-Za-z_][A-Za-z0-9_]*)>");

    private LogParseSupport() {}

    public record ParseResult(boolean ok, Map<String, Object> fields, Map<String, Object> raw, List<Map<String, Object>> errors) {}

    /** Java Pattern 命名分组不允许下划线；编译前映射为安全名，取组时还原原名。 */
    private record SanitizedRegex(String pattern, Map<String, String> groupNames) {}

    @SuppressWarnings("unchecked")
    public static ParseResult parseSample(Map<String, Object> rule, String sample) {
        String text = sample == null ? "" : sample;
        List<Map<String, Object>> errors = new ArrayList<>();
        Map<String, Object> raw = null;
        String parser = str(rule.get("parser"));
        if ("JSON".equals(parser)) {
            try {
                Object parsed = new com.fasterxml.jackson.databind.ObjectMapper().readValue(text, Object.class);
                if (!(parsed instanceof Map<?, ?> map) || parsed instanceof List) {
                    errors.add(err(null, 0, "JSON 须为对象"));
                } else {
                    raw = new LinkedHashMap<>((Map<String, Object>) map);
                }
            } catch (Exception ex) {
                errors.add(err(null, Math.max(0, text.length() - 1), "JSON 格式有误"));
            }
        } else if ("DELIMITER".equals(parser)) {
            String d = str(rule.get("delimiter"));
            if (d.isBlank()) {
                errors.add(err("delimiter", null, "分隔符方式须填写分隔符"));
            } else {
                List<String> cols = asStringList(rule.get("columns"));
                String[] parts = text.split(Pattern.quote(d), -1);
                if (cols.isEmpty()) {
                    errors.add(err("columns", null, "分隔符方式须填写列名"));
                } else if (cols.size() != parts.length) {
                    errors.add(err("columns", null, "列数与样例不一致"));
                } else {
                    raw = new LinkedHashMap<>();
                    for (int i = 0; i < cols.size(); i++) {
                        raw.put(cols.get(i), parts[i]);
                    }
                }
            }
        } else if ("REGEX".equals(parser)) {
            String pat = str(rule.get("pattern"));
            if (pat.isBlank()) {
                errors.add(err("pattern", null, "正则方式须填写正则表达式"));
            } else if (pat.length() > 1000) {
                errors.add(err("pattern", null, "正则表达式不能超过 1000 字符"));
            } else {
                Pattern re = null;
                SanitizedRegex sanitized = null;
                try {
                    sanitized = sanitizeNamedGroups(pat);
                    re = Pattern.compile(sanitized.pattern());
                } catch (PatternSyntaxException ex) {
                    int pos = Math.max(0, ex.getIndex());
                    errors.add(err("pattern", pos, "正则表达式第 " + (pos + 1) + " 个字符附近有误"));
                }
                if (re != null) {
                    if (!NAMED_GROUP.matcher(pat).find()) {
                        errors.add(err("pattern", null, "正则表达式须含命名分组"));
                    } else {
                        Matcher mr = re.matcher(text);
                        if (!mr.find()) {
                            errors.add(err(null, null, "样例日志与正则表达式不匹配"));
                        } else {
                            raw = new LinkedHashMap<>();
                            if (mr.namedGroups() != null) {
                                for (String safeName : mr.namedGroups().keySet()) {
                                    String original = sanitized.groupNames().getOrDefault(safeName, safeName);
                                    raw.put(original, mr.group(safeName));
                                }
                            }
                        }
                    }
                }
            }
        } else {
            errors.add(err("parser", null, "解析引擎不在允许范围内"));
        }
        if (!errors.isEmpty() || raw == null) {
            return new ParseResult(false, null, null, errors);
        }
        Map<String, Object> fields = new LinkedHashMap<>();
        List<Map<String, Object>> fieldMap = asMapList(rule.get("field_map"));
        for (Map<String, Object> fm : fieldMap) {
            String source = str(fm.get("source"));
            String target = str(fm.get("target"));
            boolean present = raw.containsKey(source) && raw.get(source) != null;
            Object value;
            if (present) {
                value = raw.get(source);
            } else if (fm.containsKey("default")) {
                value = fm.get("default");
            } else {
                value = "";
            }
            if ("level".equals(source) || "level".equals(target)) {
                if (!present) {
                    value = "";
                } else {
                    value = String.valueOf(value).toUpperCase();
                }
            }
            setPath(fields, target, value);
        }
        return new ParseResult(true, fields, raw, List.of());
    }

    static SanitizedRegex sanitizeNamedGroups(String pattern) {
        Matcher nm = NAMED_GROUP.matcher(pattern);
        StringBuilder sb = new StringBuilder();
        Map<String, String> safeToOriginal = new LinkedHashMap<>();
        Map<String, String> originalToSafe = new LinkedHashMap<>();
        int seq = 0;
        while (nm.find()) {
            String original = nm.group(1);
            String safe = originalToSafe.get(original);
            if (safe == null) {
                String candidate = original.replace("_", "");
                if (candidate.isEmpty() || !Character.isLetter(candidate.charAt(0))) {
                    candidate = "g" + (++seq);
                }
                while (safeToOriginal.containsKey(candidate) && !original.equals(safeToOriginal.get(candidate))) {
                    candidate = candidate + (++seq);
                }
                safe = candidate;
                originalToSafe.put(original, safe);
                safeToOriginal.put(safe, original);
            }
            nm.appendReplacement(sb, Matcher.quoteReplacement("(?<" + safe + ">"));
        }
        nm.appendTail(sb);
        return new SanitizedRegex(sb.toString(), safeToOriginal);
    }

    public static void setPath(Map<String, Object> root, String dotted, Object value) {
        String[] parts = dotted.split("\\.");
        Map<String, Object> cur = root;
        for (int i = 0; i < parts.length - 1; i++) {
            Object next = cur.get(parts[i]);
            if (!(next instanceof Map<?, ?>)) {
                Map<String, Object> child = new LinkedHashMap<>();
                cur.put(parts[i], child);
                cur = child;
            } else {
                @SuppressWarnings("unchecked")
                Map<String, Object> child = (Map<String, Object>) next;
                cur = child;
            }
        }
        cur.put(parts[parts.length - 1], value);
    }

    private static Map<String, Object> err(String field, Integer position, String msg) {
        Map<String, Object> e = new LinkedHashMap<>();
        if (field != null) {
            e.put("field", field);
        }
        if (position != null) {
            e.put("position", position);
        }
        e.put("msg", msg);
        return e;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    @SuppressWarnings("unchecked")
    private static List<String> asStringList(Object v) {
        if (v instanceof List<?> list) {
            List<String> out = new ArrayList<>();
            for (Object o : list) {
                out.add(String.valueOf(o));
            }
            return out;
        }
        return List.of();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> asMapList(Object v) {
        if (!(v instanceof List<?> list)) {
            return List.of();
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object o : list) {
            if (o instanceof Map<?, ?> m) {
                out.add(new LinkedHashMap<>((Map<String, Object>) m));
            }
        }
        return out;
    }
}
