#!/usr/bin/env bash
# CSC 本地回归检查（verify.sh 第 3 步会自动调用它，也可以单独跑）
#
# 首轮 verify.sh 的覆盖盘点（docs/csc/verify-first-run.txt）：
#   1/3 Java        本仓库没有 pom.xml —— 跳过
#   2/3 HTML        只校验内联 <script> 的语法
#   3/3 npm test    vitest：121 文件 / 1356 用例
#
# 缺的那一块是**类型检查**：vitest 走的是 esbuild 转译，只去掉类型、不做检查，
# 所以 tsc 能抓到的错误（签名对不上、少传参数、联合类型没收窄…）在全绿的测试里
# 照样溜过去。前端与后端各有一份 tsconfig，两边都要查。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

echo "== regress 1/3 前端类型检查（tsc --noEmit）=="
npx tsc --noEmit

if [ -f backend/tsconfig.json ]; then
  echo "== regress 2/3 后端类型检查（backend/tsc --noEmit）=="
  (cd backend && npx tsc --noEmit)
fi

# T-010：数据库打不开时必须报出「哪个文件 + 错误码 + 该查什么」。
# 夹具只在 backend/.tmp-test/ 下，跑完即删；要求 better-sqlite3 可加载
# （不可加载时先看 `node scripts/check-sqlite-native.mjs`）。
if [ -f backend/src/test/db-open-failure.test.ts ]; then
  echo "== regress 3/3 数据库打开失败路径（backend node:test）=="
  (cd backend && node node_modules/tsx/dist/cli.mjs --test src/test/db-open-failure.test.ts)
fi

echo "REGRESS OK"
