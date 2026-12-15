# Batch 014 — 无损视觉坐标重参数化

## 为什么做

如果模型识别水平方向比垂直方向更可靠，能否把原任务自动转换成水平任务再反算答案？不训练、不增加请求次数、不修改图像像素值，通过可逆的几何变换改变模型看到的任务形式。方向偏好只是待验证假设，不预设哪个方向更容易；如果所有方向误差相同，则没有收益。变换仅限以图像坐标系表述、且对象身份不会受变换影响的二维相对位置。文字、箭头、手性、真实世界上下/重力、三维视角不能直接套用。

## 已有研究（原始摘要/主页初核，不是复现或新颖性确认）
- RotBench, EACL 2026: https://aclanthology.org/2026.eacl-long.259/ ，图像方向识别基准。
- SpinBench: https://spinbench25.github.io/ ，视角及旋转与空间推理诊断。
- Mind the Gap: https://stogiannidis.github.io/projects/mind-the-gap/index.html ，多模态空间推理失败诊断。
- Equivariance-Gated Cascades for Spatial Visual Questions: https://lacuna.tiptreesystems.com/hypothesis/equivariance-gated-cascades-for-spatial-visual-questions-4a05e982dee29165 ，公开假设页面，提出已知答案映射的变换检查；不是已经验证有效的论文证据。本轮独立实现四种方向转换，不主张原创。不照搬源码，全文、代码许可待查。

## 设计

32 张纯合成图（16 dev，16 holdout），后者采用不同长宽比、底色及更多干扰。红圆、蓝方各一个，两轴关系均衡。每图两种原坐标轴问题，每问题四个独立单图单调用实验臂：native、reverse（沿问题轴反射）、swap（无插值对角线转置，交换轴）、swap_reverse（交换轴再反射）。输出为 LEFT/RIGHT 或 ABOVE/BELOW，程序映射回原始参照系。图像、问题轴与方法决定输入；真值与目标坐标均不传入请求。固定方向方案（两轴都用水平问题、两轴都用垂直问题）均可从上述单调用记录中构建，开发集确定方向后才能在未用留出集确认，不能挑选每题正确臂，也不将四调用一致性结果算作单调用收益。记录修正和回归、实际Token、时延、拒答、四视图一致但错误。留出仍为同生成器家族，非真实盲测。初次 dry-run 为 16 次请求计划；完整实验 256 次请求组合，未执行。

## 离线结果

`results/spatial_014_audit.json`：256/256 变换的实测颜色像素质心经答案映射后与冻结真值一致，256/256 逆变换逐像素完全还原。该离线结果只证明数学转换和实现正确，不能证明模型收益。四种二值判断的穷举中（2种真值 × 16种预测组合）28种互相不一致、2种全对、2种一致但全错；不是实际错误概率。尤其如果模型始终把左右反着理解，所有变换仍可给出一致的错误结论。故不将一致性设作安全门控或默认四倍请求策略。

## 复现

```
python spatial_014.py --audit
python spatial_014.py --groups 2 --max-requests 16
python -m unittest -q
python validate_registry.py
```

默认仅 dry-run。DNS 仍无法解析 api.deepseek.com、原 OVH 主机；环境未配置 DEEPSEEK_API_KEY。未调用真实模型、未重试已暂停的远控、未产生费用。未上传研究库或修改 DVR。后续优先使用合规端点完成 P0 实测，再考虑更广的真实空间任务。