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

# 后端失败路径（backend node:test，不需要真实 Supabase）：
#   T-010 db-open-failure        数据库打不开时报出「哪个文件 + 错误码 + 该查什么」
#   T-011 realtime-log-redaction realtime 恢复分支的日志不带凭据
#   T-022 startup-config-missing production 缺配置 / 配置不安全时的启动失败提示（占位配置、真实进程）
#   T-026 realtime-subscription-cleanup  subscribeRoom 重复取消不误删别的连接的订阅
#   T-029 config-missing-degradation     可选配置缺失时照常启动并如实降级（占位配置、真实进程）
#   C-007 stream-catch-up                SSE 建连先订阅：窗口期事件不丢、与续传去重
# 夹具只在 backend/.tmp-test/ 与本机回环端口上；要求 better-sqlite3 可加载
# （不可加载时先看 `node scripts/check-sqlite-native.mjs`）。
BACKEND_FAILURE_TESTS=()
for t in src/test/db-open-failure.test.ts src/test/realtime-log-redaction.test.ts src/test/startup-config-missing.test.ts src/test/realtime-subscription-cleanup.test.ts src/test/config-missing-degradation.test.ts src/test/stream-catch-up.test.ts; do
  [ -f "backend/$t" ] && BACKEND_FAILURE_TESTS+=("$t")
done
if [ ${#BACKEND_FAILURE_TESTS[@]} -gt 0 ]; then
  echo "== regress 3/3 后端失败路径（backend node:test）=="
  (cd backend && node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 "${BACKEND_FAILURE_TESTS[@]}")
fi

echo "REGRESS OK"
