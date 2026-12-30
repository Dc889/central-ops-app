// node infra/collector-sim/seed-cluster-demo.mjs --dry-run 输出事务脚本。
// 设置 PGHOST、PGPORT、PGDATABASE、PGUSER、PGPASSWORD 后使用 --apply 调用 psql。
// 采集范围通过 COLLECTOR_HOSTS 设置为 HOST000101 至 HOST000112 的逗号分隔列表。
import { spawnSync } from 'node:child_process';

const mode = process.argv.slice(2);
if (mode.length !== 1 || !['--dry-run', '--apply'].includes(mode[0])) {
  throw new Error('请选择 --dry-run 或 --apply');
}
const statements = ['BEGIN;'];
const epoch = "(SELECT reset_epoch FROM ops.cmdb_biz WHERE biz_id = 'BIZ-001' AND NOT deleted)";
const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
function insert(table, columns, values, key) {
  statements.push('INSERT INTO ops.' + table + ' (' + columns + ',reset_epoch) VALUES (' +
    values.map(literal).join(',') + ',' + epoch + ') ON CONFLICT (' + key + ') DO NOTHING;');
}
const names = ['推理集群', '训练集群', '验证集群'];
const hosts = [];
for (const [index, name] of names.entries()) {
  const cluster = 'DEMO-C' + (index + 1);
  const module = 'DEMO-M' + (index + 1);
  insert('cmdb_cluster','cluster_id,cluster_name,biz_id,env',[cluster,name,'BIZ-001','TEST'],'cluster_id');
  insert('cmdb_module','module_id,module_name,cluster_id,module_type',[module,name + '计算模块',cluster,index === 1 ? 'TRAIN' : 'INFER'],'module_id');
  for (let i = 0; i < 4; i++) {
    const n = 101 + index * 4 + i;
    const id = 'HOST000' + n;
    hosts.push(id);
    insert('cmdb_ci','ci_id,ci_type,ci_name',[id,'HOST','compute-' + n],'ci_id');
    insert('cmdb_host','ci_id,module_id,hostname,intranet_ip,device_model,os,run_status,card_count',
      [id,module,'compute-' + n,'10.77.8.' + n,'G2','Linux','ONLINE',8],'ci_id');
    for (let slot = 1; slot <= 8; slot++) {
      insert('cmdb_card','card_id,ci_id,slot_no,health_status',[id + '-' + slot,id,slot,'HEALTHY'],'card_id');
    }
  }
}
const task = 'TASK-DEMO-8CARD';
insert('mon_task','task_id,task_name,plugin_id,plugin_version,obj_model,targets,interval_sec,deploy_status',
  [task,'集群算力卡采集','PLG000002','1.2.0','CARD',JSON.stringify(hosts),2,'NOT_DISPATCHED'],'task_id');
for (const host of hosts) {
  insert('mon_task_target','task_id,ci_id,status',[task,host,'PENDING'],'task_id,ci_id');
}
statements.push('COMMIT;');
const sql = statements.join('\n');
if (mode[0] === '--dry-run') {
  console.log(sql);
} else {
  const result = spawnSync('psql',['-X','-v','ON_ERROR_STOP=1'],{input:sql,stdio:['pipe','inherit','inherit']});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
