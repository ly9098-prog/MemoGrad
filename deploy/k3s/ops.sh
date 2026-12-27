#!/usr/bin/env bash
# Local single-node K3s operations.
set -euo pipefail
umask 077

usage() {
  printf '%s\n' \
    'Usage: ops.sh health https://hostname[:port] [namespace]' \
    '       ops.sh reload-nginx [namespace]' \
    '       ops.sh status [namespace]' \
    'Run as root on the K3s server. The default namespace is memograd.' >&2
  exit 2
}

(( $# > 0 )) || usage
operation="$1"
shift
namespace=memograd
case "$operation" in
  health)
    (( $# >= 1 && $# <= 2 )) || usage
    # Accept an HTTPS origin only: no userinfo, path, query or fragment.
    [[ "$1" =~ ^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?/?$ ]] || usage
    origin="${1%/}"
    if (( $# == 2 )); then namespace="$2"; fi
    ;;
  reload-nginx|status)
    (( $# <= 1 )) || usage
    if (( $# == 1 )); then namespace="$1"; fi
    ;;
  *) usage ;;
esac
[[ ${#namespace} -le 63 && "$namespace" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || usage

# Never print raw tool diagnostics, command arguments or failed tool stdout.
stage='root check (run on the K3s server as root)'
report_failure() {
  local status=$?
  if (( status != 0 )); then
    printf 'K3s operation failed during %s.\n' "$stage" >&2
  fi
  return "$status"
}
trap report_failure EXIT
[[ "$(id -u 2>/dev/null)" == 0 ]]
stage='K3s prerequisite check'
command -v k3s >/dev/null 2>&1

kubectl_local() {
  # Ignore KUBECONFIG and pin the API endpoint to this node.
  k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml \
    --server https://127.0.0.1:6443 --namespace "$namespace" \
    --request-timeout=15s "$@" 2>/dev/null
}

case "$operation" in
  health)
    stage='curl prerequisite check'
    command -v curl >/dev/null 2>&1
    deployments=(deployment/{postgres,redis,app,worker,scheduler,admin,web,nginx})
    stage='Deployment Available checks'
    kubectl_local wait --for=condition=Available --timeout=60s \
      "${deployments[@]}" >/dev/null
    for deployment in "${deployments[@]}"; do
      stage="active replica check for $deployment"
      state="$(kubectl_local get "$deployment" \
        -o 'jsonpath={.spec.replicas}:{.status.availableReplicas}:{.metadata.generation}:{.status.observedGeneration}:{.status.conditions[?(@.type=="Available")].status}')"
      IFS=: read -r desired available generation observed condition <<< "$state"
      # Available alone can be true for a Deployment scaled down to zero.
      [[ "$desired" =~ ^[1-9][0-9]*$ && "$available" == "$desired" \
        && "$generation" =~ ^[1-9][0-9]*$ && "$observed" == "$generation" \
        && "$condition" == True ]]
    done
    stage='HTTPS health/live check'
    # --disable must be first: do not read root's .curlrc or any netrc.
    # Bypass proxy environment variables; never follow redirects or skip TLS.
    http_status="$(curl --disable --no-netrc --noproxy '*' --proto '=https' \
      --connect-timeout 5 --max-time 15 --fail --silent \
      --output /dev/null --write-out '%{http_code}' \
      "$origin/health/live" 2>/dev/null)"
    [[ "$http_status" == 200 ]]
    printf '%s\n' 'All 8 Deployments are Available with active replicas; HTTPS health/live returned 200.'
    ;;
  reload-nginx)
    stage='Nginx configuration check and reload'
    # A single exec keeps both commands in the same Pod and container.
    kubectl_local exec deployment/nginx --container nginx -- \
      sh -ec 'nginx -t && nginx -s reload' >/dev/null
    printf '%s\n' 'Nginx configuration passed; reload signal sent.'
    ;;
  status)
    stage='resource status query'
    # Default tables contain no env, Secret data, logs or describe diagnostics.
    status_output="$(kubectl_local get deployments,pods,services,persistentvolumeclaims)"
    printf '%s\n' "$status_output"
    ;;
esac
