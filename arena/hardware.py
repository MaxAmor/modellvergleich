"""Graphics card detection and GPU load for the setup wizard, the status line and the benchmark.

Order: configured GPU server (gpu_status_url) or nvidia-smi (exact), else the NVIDIA driver in /proc (memory estimated
from the card name) or AMD via sysfs. Integrated graphics and Intel cards are never counted as the graphics card
(Ollama in the container does not use them); they are only reported under "others".
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.request
from pathlib import Path

from arena import gpu_status as gpu_sampler, settings

DETECTION_CACHE_S = 60
GPU_STATUS_CACHE_S = 1.0
MIN_DEDICATED_VRAM_BYTES = 2 * 1024**3
DRM_DEVICES = Path("/sys/class/drm")
KFD_NODES = Path("/sys/class/kfd/kfd/topology/nodes")
NVIDIA_GPUS = Path("/proc/driver/nvidia/gpus")
AMD_VENDOR, INTEL_VENDOR = "0x1002", "0x8086"

# Graphics memory of common NVIDIA cards (smallest variant) – in the container only the name is visible, not the memory
VRAM_TABLE = [
    (r"5090 laptop", 24), (r"5080 laptop", 16), (r"5070 ti laptop", 12), (r"5070 laptop", 8), (r"5060 laptop", 8), (r"5050 laptop", 8),
    (r"4090 laptop", 16), (r"4080 laptop", 12), (r"4070 laptop", 8), (r"4060 laptop", 8), (r"4050 laptop", 6),
    (r"3080 ti laptop", 16), (r"3080 laptop", 8), (r"3070 ti laptop", 8), (r"3070 laptop", 8), (r"3060 laptop", 6),
    (r"3050 ti laptop", 4), (r"3050 laptop", 4), (r"2080 super.*laptop|2080.*(max-q|laptop)", 8), (r"2070.*(max-q|laptop)", 8),
    (r"2060.*(max-q|laptop)", 6), (r"1660 ti.*(max-q|laptop)", 6), (r"1650.*(max-q|laptop)", 4),
    (r"5090", 32), (r"5080", 16), (r"5070 ti", 16), (r"5070", 12), (r"5060 ti", 8), (r"5060", 8),
    (r"4090", 24), (r"4080", 16), (r"4070 ti super", 16), (r"4070", 12), (r"4060 ti", 8), (r"4060", 8),
    (r"3090", 24), (r"3080 ti", 12), (r"3080", 10), (r"3070", 8), (r"3060 ti", 8), (r"3060", 12), (r"3050", 6),
    (r"2080 ti", 11), (r"2080", 8), (r"2070", 8), (r"2060 super", 8), (r"2060", 6), (r"1660", 6), (r"1650", 4),
    (r"1080 ti", 11), (r"1080", 8), (r"1070", 8), (r"1060", 3), (r"titan rtx", 24), (r"a6000", 48), (r"a5000", 24), (r"a4000", 16), (r"a2000", 6),
]
# Intel graphics cards (Arc) by PCI device id; everything else from Intel is integrated graphics
INTEL_ARC = {0x56a0: ("Intel Arc A770", 16), 0x56a1: ("Intel Arc A750", 8), 0x56a2: ("Intel Arc A580", 8), 0x56a5: ("Intel Arc A380", 6),
             0x56a6: ("Intel Arc A310", 4), 0x56a3: ("Intel Arc A380", 6), 0x56a4: ("Intel Arc A310", 4),
             0xe20b: ("Intel Arc B580", 12), 0xe20c: ("Intel Arc B570", 10)}


class _TimedCache:
    """One value with its age; thread-safe enough for a status cache (worst case: computed twice)."""

    def __init__(self, max_age: float) -> None:
        self.max_age = max_age
        self.value = None
        self.time = 0.0
        self.lock = threading.Lock()

    def get(self, compute, fresh: bool = False):
        with self.lock:
            if not fresh and self.value is not None and time.time() - self.time <= self.max_age:
                return self.value
        value = compute()
        with self.lock:
            self.value, self.time = value, time.time()
        return value

    def invalidate(self) -> None:
        with self.lock:
            self.time = 0.0


_detection = _TimedCache(DETECTION_CACHE_S)
_remote_status = _TimedCache(GPU_STATUS_CACHE_S)
_sampler = gpu_sampler.Sampler()



def normalize_gpu_status(status: dict | None) -> dict | None:
    """Accept both wire formats of the GPU status sampler: English (now/history/utilization) and the older German one."""
    if not status:
        return status
    now = status.get("now") or status.get("jetzt")
    if now is not None and "utilization" not in now and "auslastung" in now:
        now = {**now, "utilization": now["auslastung"]}
    rest = {k: v for k, v in status.items() if k not in ("jetzt", "verlauf")}
    if now is not None:
        now = {k: v for k, v in now.items() if k != "auslastung"}
    return {**rest, "now": now, "history": status.get("history") or status.get("verlauf") or []}

def _short_name(name: str) -> str:
    return name.replace("NVIDIA ", "").replace("GeForce ", "")


# ---------------------------------------------------------------- GPU load
def _remote_gpu_status(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(url, timeout=3) as response:
            return json.load(response)
    except (OSError, ValueError):
        return None   # GPU server not reachable: no load shown


def gpu_status() -> dict | None:
    """Load: configured GPU server (gpu_status_url) > nvidia-smi in the container > nothing.
    Wire format of the GPU server: {"now": {...}, "history": [...]} (see gpu_status.py); older samplers send jetzt/verlauf."""
    url = settings.get("gpu_status_url")
    if url:
        return normalize_gpu_status(_remote_status.get(lambda: _remote_gpu_status(url) or {}) or None)
    return _sampler.status() if gpu_sampler.available() else None


def invalidate_gpu_status() -> None:
    _remote_status.invalidate()


# ---------------------------------------------------------------- detection
def _amd_integrated() -> set[str]:
    """PCI addresses of integrated AMD graphics (APU, e.g. Radeon in a Ryzen): no own memory according to the KFD
    topology (local_mem_size 0) – the "VRAM" is taken from main memory and Ollama does not use such chips."""
    addresses = set()
    for path in KFD_NODES.glob("*/properties"):
        try:
            values = dict(line.split(" ", 1) for line in path.read_text().splitlines() if " " in line)
            if int(values.get("simd_count", 0)) > 0 and int(values.get("local_mem_size", 1)) == 0:
                location = int(values.get("location_id", -1))
                addresses.add(f"{(location >> 8) & 0xff:02x}:{(location >> 3) & 0x1f:02x}.{location & 0x7}")
        except (OSError, ValueError):
            continue   # node without readable properties
    return addresses


def _pci_address(device: Path) -> str:
    return device.resolve().name[-7:]   # "0000:05:00.0" → "05:00.0"


def _other_graphics() -> list[dict]:
    """Graphics Ollama in the container doesn't use – only shown as information in the wizard."""
    integrated, others = _amd_integrated(), []
    for device in sorted(DRM_DEVICES.glob("card[0-9]*/device")):
        try:
            vendor = (device / "vendor").read_text().strip()
            if vendor == AMD_VENDOR and _pci_address(device) in integrated:
                size = int((device / "mem_info_vram_total").read_text()) / 1024**3
                others.append({"name": "AMD Radeon (im Prozessor)", "vram_gb": round(size, 1), "kind": "amd-apu"})
            elif vendor == INTEL_VENDOR:
                device_id = int((device / "device").read_text().strip(), 16)
                if device_id in INTEL_ARC:
                    name, size = INTEL_ARC[device_id]
                    others.append({"name": name, "vram_gb": size, "kind": "intel-card"})
                elif not any(item["kind"] == "intel-igpu" for item in others):
                    others.append({"name": "Intel-Grafik (im Prozessor)", "vram_gb": None, "kind": "intel-igpu"})
        except (OSError, ValueError):
            continue   # device without the expected sysfs files
    return others


def _nvidia_from_driver() -> dict | None:
    for info in sorted(NVIDIA_GPUS.glob("*/information")):
        try:
            for line in info.read_text().splitlines():
                if line.startswith("Model:"):
                    name = _short_name(line.split(":", 1)[1].strip())
                    vram = next((size for pattern, size in VRAM_TABLE if re.search(pattern, name.lower())), None)
                    return {"name": name, "vram_gb": vram, "estimated": vram is not None, "vendor": "nvidia"}
        except OSError:
            continue
    return None


def _amd_card(fallback_name: str | None) -> dict | None:
    integrated = _amd_integrated()
    for device in sorted(DRM_DEVICES.glob("card*/device")):
        try:
            if _pci_address(device) in integrated:
                continue   # integrated graphics, no own memory
            total = int((device / "mem_info_vram_total").read_text())
            if total > MIN_DEDICATED_VRAM_BYTES:
                return {"name": fallback_name or "AMD-Grafikkarte", "vram_gb": round(total / 1024**3), "estimated": False, "vendor": "amd"}
        except (OSError, ValueError):
            continue
    return None


def _graphics_card() -> dict:
    status = gpu_status()
    status = normalize_gpu_status(status)
    if status and status.get("now"):
        now = status["now"]
        return {"name": _short_name(now["name"]), "vram_gb": round(now["vram_max_gb"]), "estimated": False, "vendor": "nvidia",
                "source": "server" if settings.get("gpu_status_url") else "nvidia-smi"}
    name = os.environ.get("GPU_NAME") or None
    return _nvidia_from_driver() or _amd_card(name) or {"name": name, "vram_gb": None, "estimated": False, "vendor": None}


def _detect_now() -> dict:
    return {**_graphics_card(), "others": _other_graphics()}


def detect(fresh: bool = False) -> dict:
    """Cached for 60 s – the settings page should open without waiting."""
    return _detection.get(_detect_now, fresh)


def invalidate_detection() -> None:
    _detection.invalidate()


def label() -> str:
    """Short text for the status line: configured name, configured memory or the measured card."""
    values = settings.load()
    if values.get("gpu_name"):
        return values["gpu_name"]
    if values.get("vram_gb"):
        return f"Grafikkarte · {values['vram_gb']:g} GB"
    detected = detect()
    return detected["name"] if detected.get("name") and detected.get("source") in ("server", "nvidia-smi") else "ohne Grafikkarte"


def max_model_gb() -> float:
    """Model file ≤ graphics memory − 1.5 GB → room left for the context."""
    return settings.max_model_gb(None if settings.get("vram_gb") else detect().get("vram_gb"))
