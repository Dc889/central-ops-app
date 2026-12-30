import bastionRule from "../../config/log-cleaning/bastion-rules.json" with { type: "json" };
const people = ["陈启明","李明","赵强","孙悦","许诺","何静","高远"];
const hosts = ["gpu-a01","gpu-b05","gpu-b02","gpu-c01","gpu-d01","gpu-d03"];
const biz = ["智能客服推理","智能文档处理","模型训练平台","内部测试环境"];
const jobs = ["节点接入","推理服务发布","模型加载","容量调整","网络变更","采集巡检"];
const models = ["运维问答","日志归类","指标解读","知识检索","告警摘要","工单归类"];
const logs = ["堡垒机登录日志","服务访问日志","模型调用日志","采集运行日志","节点事件日志","任务调度日志"];
const metrics = ["CPU 利用率","内存利用率","GPU 利用率","显存利用率","磁盘占用率","网络丢包率"];
const documents = ["节点巡检","服务发布","模型调度","容量规划","网络巡检","日志排查"];
const notes = ["检查节点心跳与采集周期，核对最近一次成功采样。","核对服务健康检查，再查看发布工单。","核对模型版本和运行节点，查看显存利用率。","按业务查看高峰时段负载与剩余容量。","核对交换设备端口状态与丢包率。","按主机、日志级别与时间范围检索异常记录。"];
const stages = ["受理","审核","实施","验收"];
const active = ["启用","启用","启用","启用","启用","停用"];
const seq = n => String(n + 1).padStart(3,"0");
const at = n => "2026-12-29 " + String(14 - n).padStart(2,"0") + ":15:00";
const id = prefix => i => prefix + "-" + seq(i);
const names = (items, suffix) => items.map(item => item + suffix);
const data = new Map();

function make(columns, fields, count = 6) {
  const rows = Array.from({length:count}, (_, i) => Object.fromEntries([
    ["id", seq(i)],
    ...columns.map((key, k) => {
      const field = fields[k];
      const value = typeof field === "function" ? field(i) : Array.isArray(field) ? field[i % field.length] : field;
      return [key,value];
    })
  ]));
  return {columns, rows, total:rows.length};
}
function register(path, tab, header, ...fields) {
  const table = make(header.split("|"), fields);
  data.set(path + ":" + tab, table);
  return table;
}
const entry = "/service/entry";
const tickets = register(entry,"tickets","工单编号|服务项|申请人|当前阶段|工单状态|提交时间|更新时间",id("WO"),jobs,people,stages,["处理中","待审核","处理中","已完成"],i=>at(i+1),at);
const catalog = names(jobs,"流程");
register(entry,"catalog","目录编号|服务项名称|所属分类|绑定流程|SLA 策略|上架状态|更新时间",id("CAT"),jobs,["资源服务","应用服务"],catalog,["标准响应","优先响应"],["上架","上架","上架","上架","上架","下架"],at);
const flows = register(entry,"flows","流程编号|流程名称|入场类型|阶段数|版本|状态|更新时间",id("WF"),catalog,jobs,4,"v1.2",active,at);
register("/service/settings","sla","策略编号|策略名称|适用流程|服务时间|响应时限|解决时限|状态",id("SLA"),names(jobs,"响应策略"),catalog,["全天","工作日"],["15 分钟","30 分钟"],["4 小时","8 小时"],active);
register("/service/settings","mail","渠道编号|渠道名称|收件邮箱|绑定流程|最近测试结果|状态",id("MAIL"),names(jobs,"通知"),i=>"ops"+seq(i)+"@example.invalid",catalog,["成功","成功","成功","成功","成功","超时"],active);
const survey="/service/survey";
const forms=names(jobs,"回访问卷");
register(survey,"design","问卷编号|问卷名称|评价维度|评分范围|有效期|状态|更新时间",id("Q"),forms,["响应速度","处理质量","服务沟通"],"1–5 分","7 天",active,at);
register(survey,"triggers","规则编号|规则名称|触发时机|生效范围|延迟发送|抽样比例|状态",id("TR"),names(jobs,"回访"),"工单关闭",catalog,"30 分钟",["100%","50%"],active);
register(survey,"respondents","方案编号|方案名称|填写人|填写方式|关联问卷|状态",id("R"),names(jobs,"反馈"),people,["站内问卷","邮件问卷"],forms,["已填写","待填写"]);
const alerts="/monitor/alerts";
const levels=["重要","严重","次要","重要","次要","次要"];
register(alerts,"overview","告警编号|告警名称|级别|告警对象|所属业务|责任人|状态|发生时间",id("AL"),names(metrics,"超限"),levels,hosts,biz,people,["已恢复","待处理","处理中","已恢复"],at);
register(alerts,"analysis","时间|业务|级别|告警数|已恢复|平均恢复时长",at,biz,levels,[13,18,24,15,21,17],[10,13,20,12,18,16],["12 分钟","16 分钟","9 分钟"]);
register(alerts,"shield","规则编号|规则名称|屏蔽类型|屏蔽对象|生效时段|状态|更新时间",id("SH"),names(jobs,"维护窗口"),"定时屏蔽",hosts,"02:00–03:00",active,at);
register(alerts,"enrich","规则编号|规则名称|匹配条件|补充字段|优先级|状态|更新时间",id("EN"),names(metrics,"归属补全"),hosts,["所属业务","责任人"],i=>i+1,active,at);
const compute="/monitor/compute";
const plugins=names(metrics,"采集器");
register(compute,"tasks","任务编号|任务名称|采集插件|对象模型|采集对象数|采集周期|状态",id("TASK"),names(metrics,"采样"),plugins,"算力服务器",[12,8,6],"60 秒",active);
register(compute,"policies","策略编号|策略名称|监控指标|触发条件|告警级别|绑定任务|状态",id("POL"),names(metrics,"阈值"),metrics,["连续 3 次超过 85%","连续 5 次超过 90%"],levels,names(metrics,"采样"),active);
register(compute,"metrics","指标标识|指标名称|对象模型|单位|来源|更新时间",["cpu.util","memory.util","gpu.util","gpu.mem","disk.used","net.loss"],metrics,"算力服务器","%",plugins,at);
register(compute,"plugins","插件编号|插件名称|适用型号|指标映射数|版本|状态|更新时间",id("PL"),plugins,["G1","G2","N1","N2"],[5,7,12],"v2.1",active,at);
const explore="/logs/explore";
const messages=["节点心跳已接收","模型加载超时","请求处理完成","任务调度完成","采集连接失败","服务检查通过"];
register(explore,"dashboard","时间|级别|主机|日志类型|内容|同类日志数",at,["INFO","ERROR","INFO","INFO","ERROR","INFO"],hosts,logs,messages,[1260,21,1850,560,12,790]);
const clusters=register(explore,"clusters","规则编号|规则名称|日志类型|聚类方式|相似度|最近执行时间|状态",id("CL"),names(logs,"聚类"),logs,"模式匹配","85%",at,active);
clusters.related={title:"聚类结果",...make(["模式","条数","占比","样例"],[messages,[40,20,15,10,10,5],["40%","20%","15%","10%","10%","5%"],i=>hosts[i]+" "+messages[i]])};
const governance="/logs/governance";
const cleaning=register(governance,"cleaning","规则编号|规则名称|日志类型|解析方式|优先级|状态|更新时间",id("CR"),logs,logs,["JSON","键值对"],i=>i+1,active,at);
register(governance,"masking","规则编号|规则名称|日志类型|脱敏字段|脱敏方式|生效时机|状态",id("MS"),names(logs,"字段遮蔽"),logs,["account","address"],"部分遮蔽","写入前",active);
register(governance,"storage","配置项|集群|策略|保留天数|状态|更新时间",logs,"日志检索集群",["冷热分层","按日归档"],[30,60,90],active,at);
register(governance,"alerts","规则编号|规则名称|日志类型|规则类型|告警级别|状态|更新时间",id("LA"),names(logs,"异常计数"),logs,"窗口计数",levels,active,at);
register("/ai/models","access","模型编号|模型名称|接入方式|适配器|连通状态|更新时间",id("M"),models,"接口调用",["对话适配器","检索适配器"],["连通","连通","连通","连通","连通","超时"],at);
register("/ai/models","grants","授权编号|应用|模型|授权对象|授权状态|生效时间",id("GR"),biz,models,people,["生效","生效","生效","生效","生效","停用"],at);
register("/ai/models","limits","策略编号|策略名称|限流维度|限制对象|每分钟请求数|超限措施|状态",id("LM"),names(models,"调用限额"),"模型",models,[1200,900,300,1500],"拒绝请求",active);
const kb=register("/ai/kb","","知识库编号|知识库名称|检索方式|文档数|可读范围|更新时间",id("KB"),names(documents,"手册"),"混合检索",[12,18,10,24],"运维组",at);
const agents=register("/ai/agents","","智能体编号|智能体名称|所属应用|绑定模型|知识库|工具|发布状态",id("AG"),names(documents,"助手"),biz,models,names(documents,"手册"),["指标查询","工单检索","日志检索"],"已发布");
const visuals=["节点负载","业务容量","告警趋势","服务质量","资源分布","工单时效"];
register("/bi/screens","templates","模板编号|模板名称|组件数|创建人|更新时间",id("TPL"),names(visuals,"大屏"),[6,8,10],people,at);
register("/bi/screens","materials","素材编号|素材名称|素材类型|文件大小|上传人|上传时间",id("MAT"),names(visuals,"图层"),"矢量图形",["12 KB","8 KB"],people,at);
for(const path of ["/bi/screens","/bi/reports"]){
  register(path,"sources","数据源编号|数据源名称|数据源类型|连接状态|创建人|更新时间",id("DS"),names(visuals,"视图"),["指标接口","关系数据库"],"连通",people,at);
}
const datasets=register("/bi/reports","datasets","数据集编号|数据集名称|数据源|字段数|创建人|更新时间",id("SET"),names(visuals,"明细"),names(visuals,"视图"),3,people,at);
register("/gateway","permissions","申请编号|应用|接口名称|权限等级|申请人|审批状态|提交时间",id("APP"),biz,names(visuals,"查询"),"只读",people,["已通过","已通过","待审批"],at);
register("/gateway","usage","时间|统计对象|请求总次数|错误请求次数|平均响应时间|可用率",at,names(visuals,"查询"),[4010,3250,2290,3830,4800,5100],[2,1,0,5,2,1],["28 ms","32 ms","41 ms"],["99.95%","99.97%","100%","99.87%","99.96%","99.98%"]);

function details(table,title,build) {
  table.details = Object.fromEntries(table.rows.map((row,i)=>[row.id,{title,...build(i,row)}]));
}
details(cleaning,"字段映射",i=>{
  const mappings = i === 0 ? bastionRule.field_map : [
    {source:"timestamp", target:"log_time"}, {source:"host", target:"host"}, {source:"content", target:"content"}
  ];
  return make(["源字段","目标字段","转换"],[
    j=>mappings[j].source, j=>mappings[j].target,
    j=>mappings[j].transform === "uppercase" && mappings[j].missing === "empty" ? "转大写，缺失留空" : "原样保留"
  ], mappings.length);
});
details(tickets,"流转记录",(i,row)=>make(["时间","阶段","经办人"],[j=>j===0?row["提交时间"]:row["更新时间"],stages,j=>people[(i+j)%people.length]],stages.indexOf(row["当前阶段"])+1));
details(flows,"流程阶段",()=>make(["顺序","阶段","办理角色"],[i=>i+1,stages,["服务台坐席","运维管理员","一线运维工程师","服务台坐席"]],4));
details(kb,"文档分段",i=>make(["分段编号","文档","内容"],[id("SEG"),documents[i],j=>[notes[i],"异常持续时关联工单并通知主维护人。","处置结束后核对恢复时间，记录处理结果。"][j]],3));
details(agents,"调试对话",i=>make(["发言方","内容"],[["操作人","助手"],["如何开展"+documents[i]+"？",notes[i],"怎样记录处理结果？","在关联工单登记检查时间、节点和恢复结果。"]],4));
details(datasets,"预览数据",i=>make(["时间","所属业务",visuals[i]], [at,biz,[48,32,57,21,50,35]]));
export function getTable(page,tab) {
  const table = data.get(page + ":" + (tab || "")) ?? null;
  if (table && table === tickets) {
    const now = new Date();
    const date = [String(now.getFullYear()).padStart(4,"0"),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
    const onCurrentDay = value => date + value.slice(10);
    for (const row of tickets.rows) {
      row["提交时间"] = onCurrentDay(row["提交时间"]);
      row["更新时间"] = onCurrentDay(row["更新时间"]);
      for (const detail of tickets.details[row.id].rows) detail["时间"] = onCurrentDay(detail["时间"]);
    }
  }
  return table;
}

