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

## 本地文件

- 本地工具、缓存、worktree 和临时文件的忽略规则写入本仓 `.git/info/exclude`，不覆盖已有条目。仅在用户明确要求共享忽略规则时修改受版本控制的 `.gitignore`。
