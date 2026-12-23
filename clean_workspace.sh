#!/usr/bin/env bash
# clean_workspace.sh — чистка «скрытых демонов» после билда.
# Убивает ОРФАНИЧЕСКИЕ gradle/java/expo-процессы (не текущий билд) и чистит кэши,
# чтобы мусор не копился в RAM/диске. Безопасно: не трогает текущий build-процесс.
set -euo pipefail

PROJECT="$(cd "$(dirname "$0")" && pwd)"
echo "=== Clean workspace: $PROJECT ==="

# 1) Сколько памяти занято до
echo "--- Memory before ---"
free -h 2>/dev/null | head -2 || echo "free not available"

# 2) Орфанические gradle daemons и java (кроме текущего shell и PID в $BUILD_PID, если задан)
SELF_PID=$$
# Если запущено из-под билда, BUILD_PID передаётся, чтобы не убить актуальный сбор
if [[ -n "${BUILD_PID:-}" ]]; then
  echo "Skipping PID $BUILD_PID (current build)"
fi

echo "--- Orphaned java/gradle/node processes ---"
for pid in $(ps aux | grep -E 'gradle|GradleDaemon|node .*expo|metro' | grep -v grep | awk '{print $2}'); do
  if [[ "$pid" == "$SELF_PID" ]]; then continue; fi
  if [[ -n "${BUILD_PID:-}" && "$pid" == "$BUILD_PID" ]]; then continue; fi
  # не трогаем текущий интерактивный процесс (tty)
  tty=$(ps -o tty= -p "$pid" 2>/dev/null || true)
  if [[ -n "$tty" && "$tty" != "?" ]]; then
    echo "Keep (tty=$tty): $pid"
    continue
  fi
  echo "Kill orphan: $pid ($(ps -o comm= -p "$pid" 2>/dev/null))"
  kill -9 "$pid" 2>/dev/null || true
done

# 3) Убить осиротевшие gradle daemons по имени (если не текущий)
if [[ -z "${BUILD_PID:-}" ]]; then
  pkill -9 -f 'GradleDaemon' 2>/dev/null || true
  pkill -9 -f 'GradleWrapperMain' 2>/dev/null || true
fi

# 4) Кэши Metro/Expo (не влияет на исходники, только скорость ре-бандла)
echo "--- Clearing Metro cache ---"
rm -rf "$PROJECT/node_modules/.cache/metro" "$PROJECT/node_modules/.cache/metro-cache" 2>/dev/null || true
rm -rf "$PROJECT/.expo/cache" 2>/dev/null || true
rm -rf "$PROJECT/.metro" 2>/dev/null || true

# 5) Проверить, что не осталось демонов
echo "--- Remaining java/gradle ---"
ps aux | grep -E 'GradleDaemon|gradlew' | grep -v grep | awk '{print $2, $3"%", $11, $12}' || echo "none"

# 6) Memory after
echo "--- Memory after ---"
free -h 2>/dev/null | head -2 || echo "free not available"

echo "=== Done ==="