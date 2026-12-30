package com.centralops.ai;

import com.centralops.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class KbService {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final SeqSupport seq;

    public KbService(JdbcTemplate jdbc, JsonSupport json, SeqSupport seq) {
        this.jdbc = jdbc; this.json = json; this.seq = seq;
    }

    public Map<String, Object> list(Integer page, Integer pageSize) {
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_base WHERE deleted=false", Integer.class);
        List<Map<String, Object>> items = jdbc.query("SELECT * FROM ops.kb_base WHERE deleted=false ORDER BY kb_id LIMIT ? OFFSET ?",
                (rs,i)->kbOut(rs), size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        if (str(body.get("kb_name")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "kb_name", "知识库名称必填");
        String name = str(body.get("kb_name")).trim();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_base WHERE deleted=false AND kb_name=?", Integer.class, name);
        if (dup != null && dup > 0) throw new ApiException(ErrorCode.DUPLICATE_NAME);
        String id = seq.nextId("KB", "kb", 6);
        jdbc.update("""
            INSERT INTO ops.kb_base (kb_id, kb_name, description, process_mode, chunk_size, overlap, visibility, embed_model, app_id, data_level, created_by, updated_by, reset_epoch, updated_at)
            VALUES (?,?,?,?,?,?,?::jsonb,?,?,?,?,?,?,?)
            """, id, name, body.get("description"), body.getOrDefault("process_mode","HEADING"),
                body.get("chunk_size")==null?500:((Number)body.get("chunk_size")).intValue(),
                body.get("overlap")==null?50:((Number)body.get("overlap")).intValue(),
                json.jsonb(body.getOrDefault("visibility", Map.of("mode","PRIVATE","group_ids",List.of(),"space_ids",List.of()))),
                body.get("embed_model"), body.get("app_id"), body.getOrDefault("data_level","INTERNAL"),
                user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        return requireKb(id);
    }

    public Map<String, Object> listDocs(String kbId, Integer page, Integer pageSize) {
        requireKb(kbId);
        int p = PageSupport.page(page); int size = PageSupport.pageSize(pageSize);
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_doc WHERE kb_id=? AND deleted=false", Integer.class, kbId);
        List<Map<String, Object>> items = jdbc.query(
                "SELECT doc_id, kb_id, title, status, chunk_count, data_level, row_version, updated_at FROM ops.kb_doc WHERE kb_id=? AND deleted=false ORDER BY doc_id LIMIT ? OFFSET ?",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("doc_id", rs.getString(1));
                    m.put("kb_id", rs.getString(2));
                    m.put("title", rs.getString(3));
                    m.put("status", rs.getString(4));
                    m.put("chunk_count", rs.getInt(5));
                    m.put("data_level", rs.getString(6));
                    m.put("row_version", rs.getInt(7));
                    m.put("updated_at", DateTimes.formatApi(rs.getObject(8)));
                    return m;
                }, kbId, size, (p-1)*size);
        return PageSupport.pageData(items, total==null?0:total, p, size);
    }

    @Transactional
    public Map<String, Object> addDoc(String kbId, Map<String, Object> body, UserPrincipal user) {
        requireKb(kbId);
        if (str(body.get("title")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "title", "标题必填");
        if (str(body.get("text")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "text", "文档内容必填");
        String docId = seq.nextId("DOC", "kb_doc", 6);
        String[] paras = Arrays.stream(str(body.get("text")).split("\\n+")).map(String::trim).filter(s->!s.isEmpty()).toArray(String[]::new);
        jdbc.update("INSERT INTO ops.kb_doc (doc_id, kb_id, title, status, chunk_count, data_level, created_by, updated_by, reset_epoch, updated_at) VALUES (?,?,?,'READY',?,?,?,?,?,?)",
                docId, kbId, str(body.get("title")).trim(), paras.length, "INTERNAL", user.userId(), user.userId(), user.resetEpoch(), DateTimes.now());
        for (int i = 0; i < paras.length; i++) {
            String cid = seq.nextId("CK", "kb_chunk", 6);
            jdbc.update("INSERT INTO ops.kb_chunk (chunk_id, doc_id, kb_id, seq, content, source, created_by, updated_by, reset_epoch) VALUES (?,?,?,?,?,?,?,?,?)",
                    cid, docId, kbId, i+1, paras[i], str(body.get("title")).trim(), user.userId(), user.userId(), user.resetEpoch());
        }
        return Map.of("doc_id", docId, "status", "READY", "job_id", "JOB-"+docId, "chunk_count", paras.length);
    }

    public Map<String, Object> chunks(String docId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_doc WHERE doc_id=? AND deleted=false", Integer.class, docId);
        if (n == null || n < 1) throw new ApiException(ErrorCode.NOT_FOUND);
        List<Map<String, Object>> items = jdbc.query("SELECT chunk_id, doc_id, kb_id, seq, content, source FROM ops.kb_chunk WHERE doc_id=? AND deleted=false ORDER BY seq",
                (rs,i)->{
                    Map<String,Object> m=new LinkedHashMap<>();
                    m.put("chunk_id", rs.getString(1)); m.put("doc_id", rs.getString(2)); m.put("kb_id", rs.getString(3));
                    m.put("seq", rs.getInt(4)); m.put("content", rs.getString(5)); m.put("source", rs.getString(6));
                    return m;
                }, docId);
        return Map.of("items", items, "total", items.size());
    }

    public Map<String, Object> search(Map<String, Object> body, UserPrincipal user) {
        if (!(body.get("kb_ids") instanceof List<?> ids) || ids.isEmpty())
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "kb_ids", "须选择知识库");
        if (str(body.get("query")).isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "query", "查询语句必填");
        List<String> visible = new ArrayList<>();
        for (Object idObj : ids) {
            String id = str(idObj);
            List<Map<String, Object>> kbs = jdbc.query("SELECT visibility FROM ops.kb_base WHERE kb_id=? AND deleted=false",
                    (rs,i)->json.map(rs.getObject(1)), id);
            if (kbs.isEmpty()) continue;
            Map<String, Object> vis = kbs.getFirst();
            String mode = str(vis.get("mode"));
            if (!"PRIVATE".equals(mode) || user.hasAnyRole("R6")) visible.add(id);
        }
        String q = str(body.get("query")).trim();
        int top = body.get("top_k") == null ? 10 : ((Number)body.get("top_k")).intValue();
        List<Map<String, Object>> hits = new ArrayList<>();
        if (!visible.isEmpty()) {
            String in = String.join(",", Collections.nCopies(visible.size(), "?"));
            List<Object> args = new ArrayList<>(visible); args.add("%"+q+"%"); args.add(top);
            hits = jdbc.query("SELECT chunk_id, content, source FROM ops.kb_chunk WHERE deleted=false AND kb_id IN ("+in+") AND content LIKE ? ORDER BY seq LIMIT ?",
                    (rs,i)->Map.of("chunk_id", rs.getString(1), "content", rs.getString(2), "source", rs.getString(3), "score", 0.92),
                    args.toArray());
        }
        return Map.of("hits", hits, "total", hits.size());
    }

    @Transactional
    public Map<String, Object> delete(String kbId, UserPrincipal user) {
        requireKb(kbId);
        jdbc.update("UPDATE ops.kb_chunk SET deleted=true WHERE kb_id=?", kbId);
        jdbc.update("UPDATE ops.kb_doc SET deleted=true WHERE kb_id=?", kbId);
        jdbc.update("UPDATE ops.kb_base SET deleted=true, updated_by=?, updated_at=? WHERE kb_id=?", user.userId(), DateTimes.now(), kbId);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> deleteDoc(String docId, UserPrincipal user) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_doc WHERE doc_id=? AND deleted=false", Integer.class, docId);
        if (n == null || n < 1) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        jdbc.update("UPDATE ops.kb_chunk SET deleted=true, updated_by=?, updated_at=? WHERE doc_id=?", user.userId(), DateTimes.now(), docId);
        jdbc.update("UPDATE ops.kb_doc SET deleted=true, updated_by=?, updated_at=? WHERE doc_id=?", user.userId(), DateTimes.now(), docId);
        return Map.of("deleted", true);
    }

    private Map<String, Object> requireKb(String id) {
        List<Map<String, Object>> rows = jdbc.query("SELECT * FROM ops.kb_base WHERE kb_id=? AND deleted=false", (rs,i)->kbOut(rs), id);
        if (rows.isEmpty()) throw new ApiException(ErrorCode.NOT_FOUND);
        return rows.getFirst();
    }
    private Map<String, Object> kbOut(java.sql.ResultSet rs) throws java.sql.SQLException {
        String kbId = rs.getString("kb_id");
        Integer docs = jdbc.queryForObject("SELECT COUNT(*) FROM ops.kb_doc WHERE kb_id=? AND deleted=false", Integer.class, kbId);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kb_id", kbId); m.put("kb_name", rs.getString("kb_name")); m.put("description", rs.getString("description"));
        m.put("process_mode", rs.getString("process_mode")); m.put("chunk_size", rs.getInt("chunk_size"));
        m.put("overlap", rs.getInt("overlap")); m.put("visibility", json.map(rs.getObject("visibility")));
        m.put("embed_model", rs.getString("embed_model")); m.put("app_id", rs.getString("app_id"));
        m.put("data_level", rs.getString("data_level")); m.put("doc_count", docs==null?0:docs);
        m.put("row_version", rs.getInt("row_version")); m.put("updated_at", DateTimes.formatApi(rs.getObject("updated_at")));
        return m;
    }
    private static String str(Object v){ return v==null?"":String.valueOf(v); }
}
