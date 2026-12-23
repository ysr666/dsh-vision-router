# Licensing scope / 许可范围

## Existing work remains MIT

The [MIT license](LICENSE) remains in effect for the DVR project material made
publicly available through commit [48c5d9c](https://github.com/ysr666/dsh-vision-router/commit/48c5d9cee77240f59ceb5d6fc093a57cee39ec81)
(the last pre-policy release draft, based on main
[d27b05f](https://github.com/ysr666/dsh-vision-router/commit/d27b05f72e99bbc089ce9717d033da75fab0c216)),
including prior external contributions. The cutoff describes the history of
this release, not a relicensing of other branches or earlier distributions.
No previously granted rights, including use, modification and redistribution,
are revoked. Third-party material keeps its original terms and notices; see
[Third-party notices](THIRD_PARTY_NOTICES.md).

## Supplemental MITNC grant for owner-held existing work

For the 3.7.0 distribution, Shirui Ye (叶石瑞) additionally offers a
non-exclusive [MITNC-1.0 license](LICENSE-MITNC) for his own original
copyrightable portions of DVR in the linked pre-policy source snapshots,
and in this release, to the extent he holds rights to make that grant.
This supplement does not apply to anyone else’s contributions, third-party
dependencies, imported material, or portions for which he does not hold the
necessary rights. In a mixed file it covers only those owner-held original
portions, never the whole file merely because of its location or Git
authorship. The scope is defined by ownership of the expression, not by
commit author, and no file-level ownership is asserted here.

This is an additional choice of permission, not a replacement or
revocation of MIT. Anyone with an existing MIT grant may continue to use
the same material under MIT; electing to rely on this additional MITNC
grant does not change those existing permissions.

## Future new contributions

After adoption of this policy, new original work by the owner, maintainers,
and external contributors is accepted
under [MIT + NO CLAUDE 1.0](LICENSE-MITNC)
(`LicenseRef-MITNC-1.0`), unless an explicit exception is documented before
merge. Maintainers must record affirmative assent before merge. A change
introducing such work must identify its covered files or
separable portions and rights holders in file notices or a scope entry here.
An unmarked file is not treated as restricted merely because it is included
in a later package or modified alongside separately marked material. The
new grant and its downstream conditions apply only to identified covered work
and its derivatives, not to independently obtained MIT material or
third-party code. See [Contributing](CONTRIBUTING.md).

The 3.7.0 release introduces this policy and includes its reference text.
It does not impose new restrictions on any existing MIT grant. The MITNC
template is from [The Shop's pinned original](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE);
the project is not claiming authorship of the license text.

## 中文说明

截至上述提交已公开的 DVR 材料（含旧外部贡献）及此前版本继续按 MIT
授权，既有使用、修改和再分发权限不撤回。第三方材料保持各自原许可与声明。
自 3.7.0 起，叶石瑞对上述快照及本版中确由本人拥有再次授权权利的旧原创部分，另行提供非独占的 MITNC-1.0 授权。这不是改授或撤销旧 MIT；旧外部贡献、他人代码和第三方依赖不在这项补充授权内。混合文件仅涉及本人持权的原创部分，不按文件或 Git 作者一刀切。

此政策生效后，项目所有者、维护者和外部贡献者新增的原创部分均采用
MITNC-1.0；合并前明确标注所覆盖的
文件或可分部分和权利人；例外须明确记录。未标注的既有文件不因打包或同一
提交而变成 MITNC。3.7.0 公开这套政策，不给既有 MIT 授权新增限制。

## Exact pixel readout contribution (PR #1015)

For the narrowed exact-pixel candidate, the supplemental new-work scope is
the independently written, copyrightable expression in
`src/lib/vision-pixel-readout.js` and `tests/vision-pixels.test.js`, and the
separable new original registration, guidance, validation and quota-reservation
additions identified by the PR diff in the existing integration files
(`src/index.js`, `src/lib/runtime-i18n-boundary.js`,
`src/lib/runtime-i18n.js`, `src/lib/structured-bootstrap.js`,
`src/lib/structured-flow-hardening.js`,
`src/lib/vision-attachment-handle-runtime.ts`,
`tests/vision-model-guidance-contract.test.js` and `package.json`).
These portions are offered under MITNC-1.0 by Shirui Ye only to the extent
he holds rights to do so. This entry does not assert ownership of uncopyrightable
ideas, interfaces, facts, other contributors' expression, dependencies,
or third-party material. Existing MIT expression and independently obtained
MIT grants remain MIT. No upstream or third-party implementation was imported
for this feature; it is an independent implementation of exact decoded pixel
sampling, with prior research acknowledged as conceptual inspiration rather
than relicensed code. The removed typed-evidence experiment is outside the
narrowed candidate's scope. Record affirmative assent as required by
[Contributing](CONTRIBUTING.md) before merge.

本次 #1015 缩减后的精确像素读取功能，仅将上述明确标出的新增独立原创且
具备著作权、确由叶石瑞持有授权权利的表达纳入 MITNC-1.0。既有 MIT 内容、
第三方依赖、上游接口及他人权利均不受影响；思想、事实和不可著作权保护的
内容不受新增授权限制。未纳入本次候选的证据回读实验不属于本次范围。
