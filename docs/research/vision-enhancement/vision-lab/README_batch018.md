# Batch 018 — 适用范围、版本与规范冲突的视觉检查

## 研究动机

017 中同类多数比较在多数异常场景中完全反转。外部规范能够破除这种不可辨识性，但规范也会过期、不适用或冲突。此处研究的是规则与观察的适用性，不是新的图像识别算法。已有先例 LogicAD (https://ojs.aaai.org/index.php/AAAI/article/view/32433)、LogicQA (https://aclanthology.org/2025.acl-industry.29/)、LogSAD (https://openaccess.thecvf.com/content/CVPR2025/html/Zhang_Towards_Training-free_Anomaly_Detection_with_Vision_and_Language_Foundation_Models_CVPR_2025_paper.html)；仅核验公开摘要和出处，未复现、未审查代码授权，不宣称原创。

## 设计

复用017的96张冻结合成图（48开发、48原留出；留出已在017查看，不是新独立确认集）。每张24个对象，由已注册布局及颜色提取观测。7个规则环境：有效、缺失、只有旧规则、同版冲突、旧规则在前、其他对象规则在前、不可信规则在前。所有规则由模拟器构造；有效规则是外部直接提供的真实规范，不是从图像推断而得。可信字段是模拟标记，并非经过实际签名或鉴权。判定限定于这一规则，不表示真实设备全面健康。

三种教学基线：同图同类比较（将无标记且未弃权当作 compliant，仅作压力对照）、盲选第一条文档、按对象/版本/可信标记过滤且只输出全部适用规则共同支持的判定（无适用规则或冲突则 unknown；如果两个冲突规范对某对象恰好同意则可报告该共同结论）。同版规则在此作为平等的备选解释而非需同时成立的合取规范。严格的 scope/revision 等值过滤是本实验约定，不是通用版本适用策略。

评分 oracle 根据独立的条件/故障清单计算三态答案；应弃权而确定回答 counted unsupported；已知答案不同且未弃权 counted wrong_known。每种规则环境重复同一图，非独立统计样本；规则与评分假设匹配，满分是程序语义检查，不是通用泛化性能。

## 实测（离线）

96图×7环境×3方法×24对象 = 48,384 对象级判定；2,016 图像-环境-方法组合。原留出集每种方法8,064个判定：

| 方法 | 三态正确 | 无依据确定回答 | 已知错误 | 不必要弃权 |
|---|---:|---:|---:|---:|
| peer | 3520 | 2784 | 768 | 992 |
| first_rule | 2688 | 2208 | 3168 | 0 |
| scoped_consensus | 8064 | 0 | 0 | 0 |

原留出多数异常8图（有效规则条件）：160植入故障，peer 检出0且32正常对象被误标；first_rule 与 scoped_consensus 均检出160且0误标。有效规范本身带来检测收益；版本过滤的优势仅发生在规则污染条件中，不能冒称新的视觉检测能力。对于误标为可信且版本适用的错误规则（无其他证据冲突），本算法仍会错误确定；目前没有可靠的规范真实性认证，不应部署为自动故障认证。

## 模型验证准备

`constraint_018.py` 生成42个 DeepSeek 请求摘要，比较给定规则的直接提示与适用性提示；仅 dry-run，未联网，所有 model accuracy/token/latency 未知。未来应在真实规则文档、视觉提取不确定性及模型自主发现异常条件下评测，并加入正确筛选后的规则直接提供基线。

```sh
python constraint_018.py --audit
python constraint_018.py
python -m unittest -q
python validate_registry.py
```

原始结果 `results/constraint_018_audit.json`，请求摘要 `results/constraint_018_dryrun.json`。未修改或发布 DVR。