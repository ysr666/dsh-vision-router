# Batch 013 — 视觉事实与逻辑推理分离

## 问题与已有研究

- CARETS, ACL 2022: https://aclanthology.org/2022.acl-long.443/ （等价提问、逻辑对称与图像扰动）
- NegVQA, Findings ACL 2025: https://aclanthology.org/2025.findings-acl.191/ （否定理解基准）
- RepARe, ICLR 2024: https://proceedings.iclr.cc/paper_files/paper/2024/hash/eef6cb60fd59b32d35718e176b4b08d6-Abstract-Conference.html （重述、增强问题与推理；尚未复现）
- Neuro-Symbolic Visual Reasoning: https://www.microsoft.com/en-us/research/publication/neuro-symbolic-visual-reasoning-disentangling-visual-from-reasoning/ （分离评价感知与推理）
- SQuINT: https://www.microsoft.com/en-us/research/publication/squinting-at-vqa-models-introspecting-vqa-models-with-sub-questions/ （感知子问题与推理问题一致性）

仅检查原始摘要/项目页面，非全文审查、许可审查或新颖性确认。本批为独立诊断实现，不声称复现论文完整方法。逻辑一致性测试、结构化输出和确定性程序汇总本身并非新发明。

## 设计

16组配对面板，每组两图只改变一个指示灯。每个划分8组、16图、答案平衡；留出布局从水平圆形改为垂直圆角矩形。两个状态为 A、B，目标是 XOR（恰有一个开启）。图中有颜色图例，没有答案文字。五臂（32×5=160个请求组合）：直接问 XOR、反向问是否同态（归一化为 XOR）、Prompt Echo、要求 A/B 布尔事实后由程序计算 XOR、文本真值事实（oracle，诊断上界，非部署方法）。各视觉臂独立请求，事实臂只有两个可见事实，不需要模型计算 XOR。oracle 只提供两个状态，不给推导答案；它的模型表现不能用于宣称视觉增强。

比较正确率、配对两图都正确率、反事实翻转、正反问题归一化后矛盾率、事实正确率及事实错但最终答案正确；实际用量与耗时由原始预测记录。仅完整配对且全方法无运输错误的图用于比较；未完成/格式错误计失败，运输错误单列停止。首批20次 dry-run，未发请求。留出是设计者已知的合成布局，不是独立真实盲测。该设计不能从单个失败绝对推断模型内部原因；oracle、事实臂和直接臂的提示/输入模式不同，差异仅提供诊断线索。

## 逻辑穷举（不是模型数据）

四种真值状态，每种有16种可能的四位报告 (A, B, XOR, SAME)。共64种。规则检查 XOR 与 SAME 是否分别符合所报 A/B。4种完全正确；48种矛盾；12种自洽但至少一项事实/回答错。最终两个回答至少一个错的48个组合中，40个被标记、8个漏检；不是按真实模型错误分布估计的检出率。两状态同时看反可生成正确的 XOR，故最终准确率不能替代感知准确率。穷举不支持把一致性作为强制真实性门控。

## 接入与复现

```sh
python validate_registry.py
python -m unittest -q
python logic_013.py --groups 2 --max-requests 20
```

已冻结PNG及清单哈希，不重新生成。真实实验沿用 HTTPTransport，默认 dry-run；需要正确凭据、端点及明确费用预算，再显式 `--execute`。匿名端点至少65秒间隔，429停止。当前 DNS 无法解析 api.deepseek.com 和原 OVH 主机，环境无 DEEPSEEK_API_KEY；没有调用真实模型，也不重试额度已耗尽的远控。未修改/上传/发布 DVR。独立研究库本地提交；GitHub 未建立远程。