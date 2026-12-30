CREATE OR REPLACE VIEW ops.v_host_biz AS
SELECT
    h.ci_id,
    h.module_id,
    m.cluster_id,
    c.biz_id
FROM ops.cmdb_host h
JOIN ops.cmdb_module m ON m.module_id = h.module_id AND m.deleted = false
JOIN ops.cmdb_cluster c ON c.cluster_id = m.cluster_id AND c.deleted = false
WHERE h.deleted = false;
