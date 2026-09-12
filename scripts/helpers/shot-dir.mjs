/**
 * 回归截图往哪写 —— 安全输出目录。
 *
 * ## 为什么有这个文件
 *
 * 探针原本把图直接盖到仓库里的 `screenshots/<域>/<名>.png`，而那些图是
 * **用户的未提交成果**。2026-09-12 在 Mac 上跑 `verify-rooms-render.mjs`，
 * 六张房间图全被覆盖 —— 监督另存了新图、又从迁移归档按原 SHA 把旧图恢复
 * 回去才算收场。
 *
 * 验证产物和用户证据共用同一个路径，这件事本身就是缺陷：**跑一次回归不该
 * 动到任何既有文件。**
 *
 * `verify-phase5.mjs` 当时写的是 `screenshots/phase5`，同一个地雷，
 * 只是还没踩到（那两张也在用户未提交清单里）。所以这段逻辑抽出来共用，
 * 不各写一份等着漂移（ARCHITECTURE_RULES §10）。
 *
 * ## 规矩
 *
 * ```
 * 不给目录   默认开一个**全新**目录 <fallbackPrefix>/<时间>-<pid>/
 * 显式给了   用 mkdir 非递归**原子占用**；已存在就直接拒绝，不覆盖、不合并
 * 任何情况   解析后落在 screenshots/ 里一律拒绝
 * ```
 *
 * 拒绝就是退出码 1 并说清楚，**不静默换个地方写** —— 悄悄改写入位置
 * 和悄悄覆盖一样糟。
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * 占住一个只属于这次运行的截图目录。
 *
 * @param {object} opts
 * @param {string} opts.envVar          读哪个环境变量作为显式目录
 * @param {string} opts.fallbackPrefix  没给时在哪个前缀下开新目录（相对仓库根）。
 *        ⚠ 必须挑一个**探针自己不会删**的位置：第一版把它放进 `.tmp-rooms`，
 *        而 verify-rooms-render 启动时正好 `rmSync` 掉那个目录当测试库用 ——
 *        目录先建后删，截图直接 ENOENT 崩在半路。现在统一放 `.tmp-shots/` 下。
 * @param {string} [opts.root]          仓库根，默认 process.cwd()
 * @returns {{ dir: string, file: (name: string) => string }}
 */
export function claimShotDir({ envVar, fallbackPrefix, root = process.cwd() }) {
  const explicit = process.env[envVar];
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
  const dir = path.resolve(root, explicit ?? path.join(fallbackPrefix, stamp));

  const protectedRoot = path.resolve(root, 'screenshots');
  if (dir === protectedRoot || dir.startsWith(protectedRoot + path.sep)) {
    console.error(`拒绝写入 ${dir}：screenshots/ 下是用户的证据图，回归产物不许落在那里`);
    process.exit(1);
  }

  try {
    mkdirSync(path.dirname(dir), { recursive: true });
    mkdirSync(dir);                  // 非递归：已存在就抛 EEXIST，等于原子占用
  } catch (e) {
    if (e?.code === 'EEXIST') {
      console.error(`拒绝写入 ${dir}：目录已存在。换一个新目录，或先自行清理 —— 本脚本不覆盖已有内容`);
      process.exit(1);
    }
    console.error(`截图目录建不起来：${dir} — ${e?.message ?? e}`);
    process.exit(1);
  }

  console.log(`  截图输出目录：${path.relative(root, dir)}`);
  return { dir, file: (name) => path.join(dir, `${name}.png`) };
}
