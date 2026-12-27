#!/usr/bin/env bash
# 本机 root 执行：bash deploy/k3s/firewall.sh [公网网卡，默认 eth0]
set -euo pipefail

fail() { printf '错误：%s\n' "$*" >&2; exit 1; }

[[ $# -le 1 ]] || fail "用法：$0 [网卡名称]"
interface="${1-eth0}"
# Linux 接口名至多 15 字节；拒绝通配符、选项及路径等非规范输入。
[[ "$interface" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,14}$ ]] || fail '网卡名称不规范'
[[ "$(id -u)" == 0 ]] || fail '必须以 root 在本机执行'

readonly CHAIN=MEMOGRAD_K3S_INPUT
for firewall in iptables ip6tables; do
  command -v "$firewall" >/dev/null 2>&1 || fail "缺少 $firewall，无法完成 IPv4/IPv6 双栈保护"
done

# 双栈均预检成功后才修改；IPv6 内核/表不可用时明确失败，禁止静默跳过。
iptables -w 5 -S INPUT >/dev/null 2>&1 || fail 'IPv4 防火墙不可用，无法完成双栈保护'
ip6tables -w 5 -S INPUT >/dev/null 2>&1 || fail 'IPv6 防火墙不可用，请检查内核支持；无法完成双栈保护'

for firewall in iptables ip6tables; do
  if ! "$firewall" -w 5 -S "$CHAIN" >/dev/null 2>&1; then
    "$firewall" -w 5 -N "$CHAIN"
  fi
  # 仅清空本脚本专属链，保留主链及其他组件的规则。
  "$firewall" -w 5 -F "$CHAIN"
  for port in 6443 10250 2379:2380; do
    "$firewall" -w 5 -A "$CHAIN" -i "$interface" -p tcp --dport "$port" -j REJECT
  done
  "$firewall" -w 5 -A "$CHAIN" -i "$interface" -p udp --dport 8472 -j REJECT
  if ! "$firewall" -w 5 -C INPUT -i "$interface" -j "$CHAIN" 2>/dev/null; then
    "$firewall" -w 5 -I INPUT 1 -i "$interface" -j "$CHAIN"
  fi
done

printf '已为网卡 %s 配置 IPv4/IPv6 K3s INPUT 防护。\n' "$interface"
