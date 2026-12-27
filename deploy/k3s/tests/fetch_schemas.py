"""Fetch pinned, standalone Kubernetes schemas for deployment CI only."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
import urllib.request

VERSION = "v1.35.0"
SCHEMAS = {
    "Namespace": "namespace-v1",
    "PersistentVolume": "persistentvolume-v1",
    "PersistentVolumeClaim": "persistentvolumeclaim-v1",
    "Secret": "secret-v1",
    "ConfigMap": "configmap-v1",
    "Deployment": "deployment-apps-v1",
    "Service": "service-v1",
    "Job": "job-batch-v1",
    "NetworkPolicy": "networkpolicy-networking-v1",
}


def fetch(destination):
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)

    def download(item):
        kind, schema = item
        url = (
            "https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/"
            f"{VERSION}-standalone-strict/{schema}.json"
        )
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=20) as response:
                    document = json.load(response)
                (destination / f"{kind}.json").write_text(json.dumps(document))
                return
            except (OSError, ValueError):
                if attempt == 2:
                    raise

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, SCHEMAS.items()))


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
    print(f"Fetched {len(SCHEMAS)} strict Kubernetes {VERSION} schemas")
