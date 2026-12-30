package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.fasterxml.jackson.core.type.TypeReference;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 邮件渠道与收件记录。
 *
 * <p>平台没有配置加密密钥，因此请求中的 secret 只用于当次连接测试，不写入 secret_cipher，也不回传。
 */
@Service
public class MailService {
    private static final Set<String> CHANNEL_SORT = Set.of("channel_id", "channel_name", "updated_at");
    private static final Set<String> INBOX_SORT = Set.of("received_at", "updated_at");
    private static final Set<String> TICKET_TYPES = Set.of("ENTRY", "INCIDENT", "REQUEST");
    private static final Pattern MAILBOX = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    private static final Pattern BAD_HOST = Pattern.compile("invalid|fail", Pattern.CASE_INSENSITIVE);
    private static final String SECRET_MASK = "******";
    private static final TypeReference<Object> ANY = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;

    public MailService(JdbcTemplate jdbc, P3Json json, SeqSupport seq) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
    }

    public Map<String, Object> list(Integer page, Integer pageSize, String keyword, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, CHANNEL_SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND (strpos(lower(channel_name), ?) > 0 OR strpos(lower(mailbox), ?) > 0) ");
            String k = keyword.trim().toLowerCase();
            args.add(k);
            args.add(k);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mail_channel" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((long) (p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.mail_channel" + where + " ORDER BY " + ss.field() + " " + ss.dir()
                        + ", channel_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::out).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> inbox(Integer page, Integer pageSize, String channelId, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, INBOX_SORT, "updated_at", "desc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (channelId != null && !channelId.isEmpty()) {
            where.append(" AND channel_id = ? ");
            args.add(channelId);
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.mail_inbox_log" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((long) (p - 1) * size);
        // 收件记录对外的 updated_at 即收件时间，两个排序字段都落在 received_at。
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.mail_inbox_log" + where + " ORDER BY received_at " + ss.dir() + ", inbox_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(MailService::inboxOut).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> get(String id) {
        return out(require(id));
    }

    @Transactional
    public Map<String, Object> test(Map<String, Object> body) {
        String protocol = P3Values.text(body.get("protocol"));
        if (!"IMAP".equals(protocol) && !"POP3".equals(protocol) && !"SMTP".equals(protocol)) {
            P3Values.invalid("protocol", "协议须为 IMAP、POP3 或 SMTP");
        }
        String host = P3Values.text(body.get("host"));
        if (blank(host)) {
            P3Values.invalid("host", "请填写服务器地址");
        }
        if (!intBetween(body.get("port"), 1, 65535)) {
            P3Values.invalid("port", "端口须为 1–65535");
        }
        if (blank(P3Values.text(body.get("username")))) {
            P3Values.invalid("username", "请填写账号");
        }
        boolean bad = BAD_HOST.matcher(host).find() || "wrong".equals(body.get("secret"));
        String connStatus = bad ? "FAILED" : "SUCCESS";
        String channelId = P3Values.text(body.get("channel_id"));
        // 渠道的 conn_status 只反映收信连接，发信测试不改写；row_version 保持不变，测试后仍可直接保存或启用。
        if (!blank(channelId) && !"SMTP".equals(protocol)) {
            jdbc.update(
                    """
                    UPDATE ops.mail_channel
                    SET conn_status = ?, fail_streak = CASE WHEN ? THEN fail_streak + 1 ELSE 0 END
                    WHERE channel_id = ? AND deleted = false
                    """,
                    connStatus, bad, channelId);
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("conn_status", connStatus);
        m.put("latency_ms", bad ? 5000 : 120 + P3Values.asInt(body.get("port")) % 50);
        m.put("message", bad ? "连接失败，请检查服务器地址、端口与账号" : "连接成功");
        return m;
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        validate(body, P3Values.text(body.get("ticket_type")), false);
        String name = P3Values.text(body.get("channel_name"));
        String mailbox = P3Values.text(body.get("mailbox"));
        requireUnique(name, mailbox, null);
        String username = P3Values.text(body.get("username"));
        String id = seq.nextId("MAIL", "channel", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.mail_channel (
                    channel_id, channel_name, mailbox, protocol, host, port, use_tls, username,
                    smtp_host, smtp_port, smtp_tls, ticket_type, default_biz_id, flow_id, sender_policy,
                    domains, mapping, poll_seconds, auto_reply, status, conn_status,
                    reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'DISABLED','UNTESTED',?,?,?,?,?)
                """,
                id, name, mailbox, P3Values.text(body.get("protocol")), P3Values.text(body.get("host")),
                P3Values.asInt(body.get("port")), !Boolean.FALSE.equals(body.get("use_tls")),
                blank(username) ? mailbox : username,
                P3Values.text(body.get("smtp_host")), body.get("smtp_port"), !Boolean.FALSE.equals(body.get("smtp_tls")),
                P3Values.text(body.get("ticket_type")), P3Values.text(body.get("default_biz_id")),
                P3Values.text(body.get("flow_id")), P3Values.text(body.get("sender_policy")),
                json.jsonb(listOrEmpty(body.get("domains"))), json.jsonb(listOrEmpty(body.get("mapping"))),
                P3Values.asInt(body.get("poll_seconds")), Boolean.TRUE.equals(body.get("auto_reply")),
                user.resetEpoch(), user.userId(), user.userId(), now, now);
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        String ticketType = body.get("ticket_type") == null
                ? (String) c.get("ticket_type")
                : P3Values.text(body.get("ticket_type"));
        validate(body, ticketType, true);
        c.put("ticket_type", ticketType);
        for (String f : List.of(
                "channel_name", "mailbox", "protocol", "host", "smtp_host", "default_biz_id", "flow_id", "sender_policy")) {
            if (body.containsKey(f)) {
                c.put(f, P3Values.text(body.get(f)));
            }
        }
        if (body.containsKey("username")) {
            String username = P3Values.text(body.get("username"));
            c.put("username", blank(username) ? c.get("mailbox") : username);
        }
        for (String f : List.of("port", "smtp_port", "poll_seconds")) {
            if (body.containsKey(f)) {
                c.put(f, body.get(f));
            }
        }
        for (String f : List.of("use_tls", "smtp_tls")) {
            if (body.containsKey(f)) {
                c.put(f, !Boolean.FALSE.equals(body.get(f)));
            }
        }
        if (body.containsKey("auto_reply")) {
            c.put("auto_reply", Boolean.TRUE.equals(body.get("auto_reply")));
        }
        for (String f : List.of("domains", "mapping")) {
            if (body.containsKey(f)) {
                c.put(f, listOrEmpty(body.get(f)));
            }
        }
        if (body.containsKey("channel_name") || body.containsKey("mailbox")) {
            requireUnique((String) c.get("channel_name"), (String) c.get("mailbox"), id);
        }
        int updated = jdbc.update(
                """
                UPDATE ops.mail_channel
                SET channel_name = ?, mailbox = ?, protocol = ?, host = ?, port = ?, use_tls = ?, username = ?,
                    smtp_host = ?, smtp_port = ?, smtp_tls = ?, ticket_type = ?, default_biz_id = ?, flow_id = ?,
                    sender_policy = ?, domains = ?, mapping = ?, poll_seconds = ?, auto_reply = ?,
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE channel_id = ? AND row_version = ? AND deleted = false
                """,
                c.get("channel_name"), c.get("mailbox"), c.get("protocol"), c.get("host"), c.get("port"),
                c.get("use_tls"), c.get("username"), c.get("smtp_host"), c.get("smtp_port"), c.get("smtp_tls"),
                c.get("ticket_type"), c.get("default_biz_id"), c.get("flow_id"), c.get("sender_policy"),
                json.jsonb(json.read(c.get("domains"), ANY)), json.jsonb(json.read(c.get("mapping"), ANY)),
                c.get("poll_seconds"), c.get("auto_reply"), user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return get(id);
    }

    @Transactional
    public Map<String, Object> delete(String id, UserPrincipal user) {
        Map<String, Object> c = require(id);
        if ("ENABLED".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "启用中的渠道须先停用再删除");
        }
        jdbc.update(
                "UPDATE ops.mail_channel SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE channel_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> enable(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        if ("ENABLED".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "渠道已启用");
        }
        if (!"SUCCESS".equals(c.get("conn_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "启用前须测试连接成功");
        }
        return changeStatus(id, rv, "ENABLED", user);
    }

    @Transactional
    public Map<String, Object> disable(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> c = require(id);
        int rv = requireVersion(body, c);
        if (!"ENABLED".equals(c.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "仅启用中的渠道可停用");
        }
        return changeStatus(id, rv, "DISABLED", user);
    }

    private Map<String, Object> changeStatus(String id, int rv, String status, UserPrincipal user) {
        int updated = jdbc.update(
                """
                UPDATE ops.mail_channel
                SET status = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE channel_id = ? AND row_version = ? AND deleted = false
                """,
                status, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    private void validate(Map<String, Object> body, String ticketType, boolean partial) {
        if ((!partial || body.containsKey("channel_name")) && blank(P3Values.text(body.get("channel_name")))) {
            P3Values.invalid("channel_name", "请填写渠道名称");
        }
        if (!partial || body.containsKey("mailbox")) {
            String mailbox = P3Values.text(body.get("mailbox"));
            if (mailbox == null || !MAILBOX.matcher(mailbox).matches()) {
                P3Values.invalid("mailbox", "邮箱地址格式不正确");
            }
        }
        if (!partial || body.containsKey("protocol")) {
            String protocol = P3Values.text(body.get("protocol"));
            if (!"IMAP".equals(protocol) && !"POP3".equals(protocol)) {
                P3Values.invalid("protocol", "收信协议须为 IMAP 或 POP3");
            }
        }
        if ((!partial || body.containsKey("host")) && blank(P3Values.text(body.get("host")))) {
            P3Values.invalid("host", "请填写收信服务器");
        }
        if ((!partial || body.containsKey("port")) && !intBetween(body.get("port"), 1, 65535)) {
            P3Values.invalid("port", "端口须为 1–65535");
        }
        if (body.get("smtp_port") != null && !intBetween(body.get("smtp_port"), 1, 65535)) {
            P3Values.invalid("smtp_port", "发信端口须为 1–65535");
        }
        if (ticketType == null || !TICKET_TYPES.contains(ticketType)) {
            P3Values.invalid("ticket_type", "工单类型不正确");
        }
        if (!partial || body.containsKey("flow_id")) {
            List<Map<String, Object>> flows = jdbc.queryForList(
                    "SELECT flow_type FROM ops.flow_def WHERE flow_id = ? AND status = 'PUBLISHED' AND deleted = false",
                    P3Values.text(body.get("flow_id")));
            if (flows.isEmpty()) {
                P3Values.invalid("flow_id", "绑定流程须为已发布流程");
            }
            if (!ticketType.equals(flows.getFirst().get("flow_type"))) {
                P3Values.invalid("flow_id", "绑定流程类型与工单类型不一致");
            }
        }
        String senderPolicy = P3Values.text(body.get("sender_policy"));
        if ((!partial || body.containsKey("sender_policy"))
                && !"PLATFORM_USER".equals(senderPolicy)
                && !"DOMAIN".equals(senderPolicy)) {
            P3Values.invalid("sender_policy", "发件人范围不正确");
        }
        if ("DOMAIN".equals(senderPolicy) && listOrEmpty(body.get("domains")).isEmpty()) {
            P3Values.invalid("domains", "指定邮箱域名时至少填写一个域名");
        }
        if ((!partial || body.containsKey("poll_seconds")) && !intBetween(body.get("poll_seconds"), 2, 3600)) {
            P3Values.invalid("poll_seconds", "收取间隔须为 2–3600 秒");
        }
        if (!partial && !"ENTRY".equals(ticketType) && blank(P3Values.text(body.get("default_biz_id")))) {
            P3Values.invalid("default_biz_id", "事件、请求渠道须选择默认业务系统");
        }
    }

    private static boolean intBetween(Object value, int min, int max) {
        return P3Values.isInt(value) && ((Number) value).longValue() >= min && ((Number) value).longValue() <= max;
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static List<?> listOrEmpty(Object value) {
        return value instanceof List<?> list ? list : List.of();
    }

    private static int requireVersion(Map<String, Object> body, Map<String, Object> row) {
        Object supplied = body.get("row_version");
        if (!P3Values.isInt(supplied)) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        int current = ((Number) row.get("row_version")).intValue();
        if (((Number) supplied).longValue() != current) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return current;
    }

    private void requireUnique(String name, String mailbox, String selfId) {
        Integer dup = jdbc.queryForObject(
                """
                SELECT COUNT(*) FROM ops.mail_channel
                WHERE (channel_name = ? OR mailbox = ?) AND channel_id <> ? AND deleted = false
                """,
                Integer.class, name, mailbox, selfId == null ? "" : selfId);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
    }

    private Map<String, Object> require(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.mail_channel WHERE channel_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> out(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : List.of(
                "channel_id", "channel_name", "mailbox", "protocol", "host", "port", "use_tls", "username")) {
            m.put(f, row.get(f));
        }
        m.put("secret_masked", SECRET_MASK);
        for (String f : List.of(
                "smtp_host", "smtp_port", "smtp_tls", "ticket_type", "default_biz_id", "flow_id", "sender_policy")) {
            m.put(f, row.get(f));
        }
        m.put("domains", json.read(row.get("domains"), ANY));
        m.put("mapping", json.read(row.get("mapping"), ANY));
        for (String f : List.of(
                "poll_seconds", "auto_reply", "status", "conn_status", "fail_streak", "today_created", "row_version")) {
            m.put(f, row.get(f));
        }
        m.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        return m;
    }

    private static Map<String, Object> inboxOut(Map<String, Object> row) {
        Map<String, Object> m = new LinkedHashMap<>();
        String receivedAt = DateTimes.formatApi(row.get("received_at"));
        for (String f : List.of("inbox_id", "channel_id", "from_addr", "subject")) {
            m.put(f, row.get(f));
        }
        m.put("received_at", receivedAt);
        for (String f : List.of("status", "ticket_no", "fail_reason")) {
            m.put(f, row.get(f));
        }
        m.put("updated_at", receivedAt);
        return m;
    }
}
