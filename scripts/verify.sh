#!/usr/bin/env bash
# CSC 验证门槛：任一步失败即退出非零
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

echo "== 1/3 Java 编译 + 测试 =="
if [ -f pom.xml ] || ls */pom.xml >/dev/null 2>&1; then
  for p in $(find . -maxdepth 2 -name pom.xml -not -path '*/node_modules/*'); do
    (cd "$(dirname "$p")" && mvn -q -DskipTests=false test)
  done
fi

echo "== 2/3 单文件 HTML 语法 =="
for f in $(git ls-files '*.html'); do
  node -e "
    const fs=require('fs');const s=fs.readFileSync('$f','utf8');
    const m=[...s.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
    for(const x of m){
      const open=x[0].split('>')[0];
      if(/src=/.test(open)) continue;
      // 只有 JS 才送进 new Function —— importmap / application/json /
      // text/template 这类是**数据或模板**，拿 JS 解析器去校验必然误报
      // （本仓库 index.html 的 <script type=\"importmap\"> 就是这么被判成语法错的）。
      const t=(open.match(/type\s*=\s*[\"']?([^\"'\s>]+)/i)||[])[1];
      if(t && !/^(module|text\/javascript|application\/javascript|application\/ecmascript|text\/ecmascript)$/i.test(t)) continue;
      new Function(x[1]);
    }
  " || { echo "语法错误: $f"; exit 1; }
done

echo "== 3/3 回归脚本（如存在） =="
# 用 if 而不是 `[ ... ] && cmd`：后者在条件不成立时整条语句返回 1，
# 配合 set -e 会让「没有可选步骤」被当成验证失败。
if [ -x scripts/regress.sh ]; then
  scripts/regress.sh
fi
if [ -f package.json ] && grep -q '"test"' package.json; then
  npm test --silent
fi

echo "VERIFY OK"
