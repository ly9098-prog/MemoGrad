#!/usr/bin/env bash
# 清理 WSL2 页缓存与可回收内核缓存（vm.drop_caches）。
#
# 只释放可回收缓存，不结束进程，也不清空 swap。
# WSL2 的 vmmem 不保证立即回落；彻底归还需在 Windows 执行 wsl --shutdown。

set -euo pipefail

LEVEL=3
DRY_RUN=0
DROP_CMD=()
DROP_DESC=""

usage() {
    cat <<'EOF'
用法: ./clean-wsl-memory.sh [选项]

选项:
  -l, --level <1|2|3>  清理级别（默认 3）
                         1 = 页缓存
                         2 = dentries 和 inodes
                         3 = 页缓存 + dentries/inodes
  -n, --dry-run        只显示当前内存和将执行的命令，不实际清理
  -h, --help           显示帮助

说明:
  - 清理前会执行 sync，避免丢弃尚未写回的脏页。
  - 非 root 时优先通过 wsl.exe 以 root 执行（免密码），其次使用 sudo。
  - 清理后缓存可能被正在运行的程序重新填充，属于正常现象。
EOF
}

die() {
    printf '错误: %s\n' "$*" >&2
    exit 1
}

is_wsl() {
    [[ -n "${WSL_DISTRO_NAME:-}" ]] || grep -qi microsoft /proc/version 2>/dev/null
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        -l|--level)
            [[ $# -ge 2 ]] || die "$1 需要一个参数"
            LEVEL="$2"
            shift 2
            ;;
        --level=*)
            LEVEL="${1#*=}"
            shift
            ;;
        -n|--dry-run)
            DRY_RUN=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            printf '未知参数: %s\n\n' "$1" >&2
            usage >&2
            exit 2
            ;;
    esac
done

case "$LEVEL" in
    1|2|3) ;;
    *) die "清理级别必须是 1、2 或 3" ;;
esac

[[ "$(uname -s)" == "Linux" ]] || die "此脚本仅支持 Linux/WSL"
[[ -r /proc/meminfo ]] || die "无法读取 /proc/meminfo"

mem_kb() {
    awk -v key="$1" '$1 == key ":" { print $2; found = 1 } END { if (!found) print 0 }' /proc/meminfo
}

buff_cache_kb() {
    local buffers cached sreclaim
    buffers="$(mem_kb Buffers)"
    cached="$(mem_kb Cached)"
    sreclaim="$(mem_kb SReclaimable)"
    printf '%d\n' "$((buffers + cached + sreclaim))"
}

print_memory() {
    local total available buffers cached sreclaim swap_total swap_free
    total="$(mem_kb MemTotal)"
    available="$(mem_kb MemAvailable)"
    buffers="$(mem_kb Buffers)"
    cached="$(mem_kb Cached)"
    sreclaim="$(mem_kb SReclaimable)"
    swap_total="$(mem_kb SwapTotal)"
    swap_free="$(mem_kb SwapFree)"

    printf '  MemTotal:     %6d MiB\n' "$((total / 1024))"
    printf '  MemAvailable: %6d MiB\n' "$((available / 1024))"
    printf '  Buff/Cache:   %6d MiB  (Buffers + Cached + SReclaimable)\n' \
        "$(((buffers + cached + sreclaim) / 1024))"
    printf '  SwapFree:     %6d / %d MiB\n' "$((swap_free / 1024))" "$((swap_total / 1024))"
}

resolve_drop_cmd() {
    if [[ "$EUID" -eq 0 ]]; then
        DROP_CMD=(sysctl -w "vm.drop_caches=$LEVEL")
    elif is_wsl && command -v wsl.exe >/dev/null 2>&1; then
        DROP_CMD=(wsl.exe)
        if [[ -n "${WSL_DISTRO_NAME:-}" ]]; then
            DROP_CMD+=(-d "$WSL_DISTRO_NAME")
        fi
        DROP_CMD+=(-u root -- sysctl -w "vm.drop_caches=$LEVEL")
    elif sudo -n true 2>/dev/null; then
        DROP_CMD=(sudo -n sysctl -w "vm.drop_caches=$LEVEL")
    elif [[ -t 0 ]] || [[ "$DRY_RUN" -eq 1 ]]; then
        DROP_CMD=(sudo sysctl -w "vm.drop_caches=$LEVEL")
    else
        die "需要 root 权限；请在终端中运行，或直接使用 sudo ./clean-wsl-memory.sh"
    fi

    printf -v DROP_DESC '%q ' "${DROP_CMD[@]}"
    DROP_DESC="${DROP_DESC% }"
}

BEFORE_AVAILABLE="$(mem_kb MemAvailable)"
BEFORE_BUFF_CACHE="$(buff_cache_kb)"

printf '== 清理前 ==\n'
print_memory
printf '\n'

resolve_drop_cmd

printf '[1/3] 刷写脏页 (sync)\n'
if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '  (dry-run，未执行)\n'
else
    sync
fi

printf '[2/3] 清理缓存 (level %s)\n' "$LEVEL"
if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '  %s\n' "$DROP_DESC"
    printf '  (dry-run，未执行)\n'
    exit 0
fi

"${DROP_CMD[@]}"

printf '\n[3/3] 清理后\n'
print_memory

AFTER_AVAILABLE="$(mem_kb MemAvailable)"
AFTER_BUFF_CACHE="$(buff_cache_kb)"
AVAILABLE_DELTA=$(((AFTER_AVAILABLE - BEFORE_AVAILABLE) / 1024))
BUFF_CACHE_DELTA=$(((AFTER_BUFF_CACHE - BEFORE_BUFF_CACHE) / 1024))
printf '\nMemAvailable 变化: %+d MiB (%d -> %d MiB)\n' \
    "$AVAILABLE_DELTA" "$((BEFORE_AVAILABLE / 1024))" "$((AFTER_AVAILABLE / 1024))"
printf 'Buff/Cache 变化:   %+d MiB (%d -> %d MiB)\n' \
    "$BUFF_CACHE_DELTA" "$((BEFORE_BUFF_CACHE / 1024))" "$((AFTER_BUFF_CACHE / 1024))"
printf '提示: WSL2 的 vmmem 不保证立即缩小；如需彻底归还内存，可在 Windows 执行 wsl --shutdown（会终止所有 WSL 会话）。\n'
