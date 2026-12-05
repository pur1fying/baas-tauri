# baas-tauri Agent 开发约定

## 默认在用户自己的 fork 开发

- 日常开发与推送均在用户自己的 fork 中进行。当前工作区的 `origin` 为 `pur1fying/baas-tauri`，`upstream` 为 `Kiramei/baas-tauri`；在其他工作区执行任务时，须通过 `git remote -v` 核实实际归属，不可仅凭远端名称推断。
- 开始任务前检查 `git status`、`git branch -vv` 和相关分支配置，保留已有提交与未提交修改。默认延续任务在 fork 中的开发分支；新任务从 fork 已确认的开发基线创建功能分支，**不得默认从 `upstream/dev` 起步，也不得把 fork 的开发历史重置到上游 `dev`**。
- 开发起点、跟踪分支、推送目标和 PR base 是四个独立选择。上游 `dev` 可作为按需同步来源及向上游贡献时的 PR base，但不因此成为日常开发基线或功能分支的跟踪目标。

## 创建分支与 worktree

- 创建分支或 worktree 时显式使用 `--no-track`，防止 Git 自动跟踪作为起点的远端分支。分支名默认使用 `codex/<task>`，用户指定名称时遵循用户要求。
- 示例：`git switch --no-track -c codex/<task> <fork-base>`；创建 worktree 时使用 `git worktree add --no-track -b codex/<task> <path> <fork-base>`。占位符必须替换为已核实的实际值，`<fork-base>` 应为当前任务的 fork 开发线或用户指定的基线。
- 功能分支仅跟踪 fork 的同名分支（通常为 `origin/<branch>`）；fork 尚无同名分支时保持未跟踪，**不得临时绑定 `upstream/dev`**。
- worktree 共享仓库的远端与分支配置。修改配置前检查对其他 worktree 的影响；worktree 的代码起点不应决定其推送目标。

## 推送与上游同步

- 未经用户明确要求，不执行 `git push` 或创建远程 PR。获准发布分支时，核实 fork 的推送 URL 后显式使用 `git push -u origin <branch>`，发布并跟踪 fork 同名分支。禁止把功能分支推到上游 `dev`，例如 `git push upstream <branch>:dev`。
- 若既有功能分支错误跟踪 `upstream/dev`，将其改为已存在的 fork 同名分支；fork 尚无该分支时先解除错误跟踪，待获准发布后再建立关联。不得为了修复跟踪配置擅自推送。
- 配置默认推送行为时仅使用仓库本地配置：确认 `origin` 为用户 fork 后，可设置 `remote.pushDefault=origin`、`branch.autoSetupMerge=false`、`push.default=current` 和 `push.autoSetupRemote=true`。这些默认值不能替代对已有 `branch.<name>.remote`、`merge`、`pushRemote` 及 remote push refspec 的检查，也不会自动修正所有既有分支。
- 需要同步上游时，在对应功能分支的 worktree 中执行 `git fetch upstream`，再按任务需要合并 `upstream/dev`；保留 fork 的开发提交和同名分支跟踪关系。不要自动 rebase、reset 或强制推送来对齐上游。
- 向上游贡献时，PR head 为用户 fork 的功能分支，PR base 单独按上游当前贡献规则或用户指定目标确认；PR base 不改变日常开发与推送目标。

## 已合并分支的核查与清理

- 在 PR 合并后、分支盘点及任务收尾时及时检查合并状态。确认功能分支已完整合入且无剩余工作后，直接删除本地分支及用户 fork 上的同名远端分支，无需重复询问；本条明确授权该范围内的远端分支删除，是上述禁止擅自 push 的例外，不授权发布提交或删除上游分支。
- 删除前更新相关远端引用，核实 PR 的合并记录及目标分支。普通合并可检查提交祖先关系；squash / rebase 合并还须比对合并提交、补丁或实际文件内容，不能仅因 `git branch --merged` 未列出、`git cherry` 显示独有提交或提交 SHA 不同就认定未合并。
- 核查分支合并后是否追加了新提交，以及关联 worktree 是否存在未提交改动或仍在进行的任务；有未合入内容、证据不充分或仍被其他任务使用时保留分支并说明原因。`main`、`master`、`dev` 及用户长期维护的开发基线不属于自动清理对象。
- 删除前检查 `git worktree list`。若目标是当前分支，先在干净工作区切换到已确认保留的 fork 分支；其他 worktree 正在使用的分支不得强行删除或连带移除目录。普通本地删除优先用 `git branch -d`；仅在已核实 squash / rebase 合并完整保留内容后才可用 `-D`。
- 远端删除仅针对已核实的用户 fork 和明确分支名，并用预期提交 SHA 的 lease 防止误删检查后新增的提交。操作后验证本地与远端分支均已移除，报告清理结果及保留原因。

## 本地文件

- 本地工具、缓存、worktree 和临时文件的忽略规则写入本仓 `.git/info/exclude`，不覆盖已有条目。仅在用户明确要求共享忽略规则时修改受版本控制的 `.gitignore`。
