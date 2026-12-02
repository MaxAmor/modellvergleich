#!/usr/bin/env python3
"""Sets up the NetView engine on this computer: Windows, macOS or Linux, with whatever graphics it has.

    python engine/install.py              ready-made engine for this system if there is one, else build it
    python engine/install.py --update     the newest engine (or: build against the newest llama.cpp release)
    python engine/install.py --build      always build from source (git, CMake and a C++ compiler needed)
    python engine/install.py --backend vulkan   pick the graphics backend: cpu, cuda, vulkan, metal, rocm
    python engine/install.py --run        start it afterwards (arguments after --run go to the engine)

The engine ends up in engine/bin/ (engine/bin/llama-netview-engine, .exe on Windows) and runs natively: Metal on a Mac,
CUDA on NVIDIA, Vulkan on AMD/Intel/NVIDIA (Windows, Linux), ROCm on AMD under Linux, otherwise the CPU.
Only the Python standard library is used.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "llama.cpp"
BIN = HERE / "bin"
EXE = "llama-netview-engine" + (".exe" if os.name == "nt" else "")
LLAMA_REPO = "https://github.com/ggml-org/llama.cpp"
# The llama.cpp version this engine is tested with. The weekly workflow (.github/workflows/engine.yml) builds and
# tests the newest llama.cpp release and moves this pin forward when everything passes.
LLAMA_PIN = (HERE / "LLAMA_VERSION").read_text().split()[0]
RELEASES = os.environ.get("NETVIEW_RELEASES", "https://api.github.com/repos/MaxAmor/modellvergleich/releases")


def say(text: str) -> None:
    print(f"[netview] {text}", flush=True)


def system() -> tuple[str, str]:
    """('windows'|'macos'|'linux', 'x64'|'arm64')"""
    name = {"Darwin": "macos", "Windows": "windows"}.get(platform.system(), "linux")
    machine = platform.machine().lower()
    return name, "arm64" if machine in ("arm64", "aarch64") else "x64"


def detect_backends() -> list[str]:
    """The graphics backends this computer can use, best first; the CPU always works."""
    os_name, arch = system()
    if os_name == "macos":
        return ["metal", "cpu"] if arch == "arm64" else ["cpu"]
    found = []
    if shutil.which("nvidia-smi") or os.environ.get("CUDA_PATH"):
        found.append("cuda")
    if os_name == "linux" and (shutil.which("rocminfo") or Path("/opt/rocm").exists()):
        found.append("rocm")
    # Vulkan runs on NVIDIA, AMD and Intel graphics with the normal driver
    if shutil.which("vulkaninfo") or os.environ.get("VULKAN_SDK") or Path("/usr/share/vulkan/icd.d").exists() \
            or Path("/etc/vulkan/icd.d").exists() or found \
            or (os_name == "windows" and Path(os.environ.get("SystemRoot", "C:/Windows"), "System32", "vulkan-1.dll").exists()):
        found.append("vulkan")
    return found + ["cpu"]


def build_tools(backend: str) -> list[str]:
    """What a source build with this backend still lacks."""
    missing = [tool for tool in ("git", "cmake") if not shutil.which(tool)]
    if backend == "cuda" and not shutil.which("nvcc"):
        missing.append("CUDA Toolkit (nvcc)")
    if backend == "vulkan" and not (shutil.which("glslc") and (os.environ.get("VULKAN_SDK") or Path("/usr/include/vulkan").exists())):
        missing.append("Vulkan SDK (glslc + Header)")
    if backend == "rocm" and not shutil.which("hipcc") and not Path("/opt/rocm/bin/hipcc").exists():
        missing.append("ROCm (hipcc)")
    return missing


def run(cmd: list[str], **kw) -> None:
    say(" ".join(str(c) for c in cmd))
    subprocess.run(cmd, check=True, **kw)


def latest_llama_release() -> str:
    out = subprocess.run(["git", "ls-remote", "--tags", "--refs", LLAMA_REPO, "b*"], check=True, capture_output=True, text=True).stdout
    tags = [line.rsplit("/", 1)[1] for line in out.splitlines() if line.rsplit("/", 1)[1][1:].isdigit()]
    return max(tags, key=lambda t: int(t[1:]))


def cmake_flags(backend: str, portable: bool) -> list[str]:
    flags = ["-DCMAKE_BUILD_TYPE=Release", "-DLLAMA_CURL=OFF", "-DLLAMA_BUILD_TESTS=OFF", "-DLLAMA_BUILD_SERVER=OFF"]
    flags += {"cuda": ["-DGGML_CUDA=ON"], "vulkan": ["-DGGML_VULKAN=ON"], "rocm": ["-DGGML_HIP=ON"],
              "metal": ["-DGGML_METAL=ON"], "cpu": ["-DGGML_METAL=OFF"] if system()[0] == "macos" else []}[backend]
    if portable:
        # one binary for every CPU of its kind: the CPU code is built in variants and the best one is loaded at start
        flags += ["-DGGML_NATIVE=OFF", "-DBUILD_SHARED_LIBS=ON"]
        if system()[0] == "windows":   # no OpenMP runtime DLL to ship: llama.cpp's own thread pool
            flags += ["-DGGML_OPENMP=OFF"]
        if system()[1] == "x64" and system()[0] != "macos":
            flags += ["-DGGML_BACKEND_DL=ON", "-DGGML_CPU_ALL_VARIANTS=ON"]
        if backend == "cuda":
            flags += ["-DCMAKE_CUDA_ARCHITECTURES=61-virtual;70-virtual;75-virtual;80-virtual;86-real;89-real"]
            if system()[0] == "linux":   # built without a driver (CI, container): libcuda comes with the driver at runtime
                flags += ["-DCMAKE_EXE_LINKER_FLAGS=-Wl,--allow-shlib-undefined"]
    return flags


def build(backend: str, ref: str, portable: bool) -> Path:
    missing = build_tools(backend)
    if missing:
        raise SystemExit(f"Missing for the build: {', '.join(missing)}. Alternatively --backend cpu or a ready-made engine (without --build).")
    if not (SRC / ".git").exists():
        run(["git", "clone", "--filter=blob:none", LLAMA_REPO, str(SRC)])
    run(["git", "-C", str(SRC), "fetch", "-q", "--tags", "origin"])
    run(["git", "-C", str(SRC), "checkout", "-q", "--force", ref])
    example = SRC / "examples" / "netview-engine"
    example.mkdir(parents=True, exist_ok=True)
    for name in ("netview-engine.cpp", "CMakeLists.txt"):
        shutil.copy2(HERE / name, example / name)
    examples = SRC / "examples" / "CMakeLists.txt"
    if "add_subdirectory(netview-engine)" not in examples.read_text():
        with examples.open("a") as f:
            f.write("\nadd_subdirectory(netview-engine)\n")
    out = SRC / f"build-{backend}{'-portable' if portable else ''}"
    run(["cmake", "-S", str(SRC), "-B", str(out), *cmake_flags(backend, portable)])
    # only the engine: with dynamically loaded backends, ggml depends on every backend module, so they are built too
    run(["cmake", "--build", str(out), "--config", "Release", "--target", "llama-netview-engine", "-j", str(os.cpu_count() or 4)])
    built = next((p for p in (out / "bin" / EXE, out / "bin" / "Release" / EXE) if p.exists()), None)
    if not built:
        raise SystemExit(f"Built, but {EXE} not found in {out / 'bin'}")
    return install_dir(built.parent, f"{backend} · llama.cpp {ref}")


def install_dir(folder: Path, label: str) -> Path:
    """Copies the engine and the libraries next to it into engine/bin."""
    if BIN.exists():
        shutil.rmtree(BIN)
    BIN.mkdir(parents=True)
    for item in folder.iterdir():
        if item.name == EXE or item.suffix in (".dll", ".so", ".dylib", ".metal") or ".so." in item.name:
            shutil.copy2(item, BIN / item.name, follow_symlinks=True)
    (BIN / "BUILD.txt").write_text(label + "\n")
    engine = BIN / EXE
    if os.name != "nt":
        engine.chmod(0o755)
    return engine


def asset_name(backend: str) -> str:
    os_name, arch = system()
    return f"netview-engine-{os_name}-{arch}-{backend}.zip"


def download(backend: str) -> Path | None:
    """A ready-made engine from the project's releases, or None when there is none for this system."""
    want = asset_name(backend)
    try:
        with urllib.request.urlopen(RELEASES, timeout=30) as response:
            releases = json.load(response)
    except Exception as error:   # offline, rate limit …
        say(f"No ready-made engines available ({error}).")
        return None
    for release in releases:
        if not release.get("tag_name", "").startswith("engine-") or release.get("draft"):
            continue
        asset = next((a for a in release.get("assets", []) if a["name"] == want), None)
        if asset:
            say(f"Downloading {want} from {release['tag_name']} …")
            BIN.parent.mkdir(exist_ok=True)
            archive = HERE / want
            with urllib.request.urlopen(asset["browser_download_url"], timeout=600) as response, archive.open("wb") as f:
                shutil.copyfileobj(response, f)
            unpacked = HERE / "download"
            if unpacked.exists():
                shutil.rmtree(unpacked)
            with zipfile.ZipFile(archive) as z:
                z.extractall(unpacked)
            archive.unlink()
            folder = next(p.parent for p in unpacked.rglob(EXE))
            engine = install_dir(folder, f"{backend} · {release['tag_name']}")
            shutil.rmtree(unpacked)
            return engine
        break   # only the newest engine release counts
    say(f"No ready-made engine for this system ({want}).")
    return None


def works(engine: Path) -> bool:
    try:
        out = subprocess.run([str(engine), "--version"], capture_output=True, text=True, timeout=60, cwd=engine.parent)
    except OSError as error:
        say(f"The engine does not start: {error}")
        return False
    say(out.stdout.strip() or out.stderr.strip())
    return out.returncode == 0


def main() -> None:
    # Windows consoles often use a legacy code page: arrows and umlauts must not stop the program
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--backend", choices=["cpu", "cuda", "vulkan", "metal", "rocm"], help="default: detected")
    parser.add_argument("--build", action="store_true", help="build from source")
    parser.add_argument("--update", action="store_true", help="newest engine or newest llama.cpp release")
    parser.add_argument("--ref", help="llama.cpp version (tag or commit) for --build")
    parser.add_argument("--portable", action="store_true", help="build for distribution (runs on every CPU of this kind)")
    parser.add_argument("--zip", help="also pack the built engine into this ZIP file")
    parser.add_argument("--run", nargs=argparse.REMAINDER, help="start it afterwards; further arguments go to the engine")
    args = parser.parse_args()

    choices = [args.backend] if args.backend else detect_backends()
    say(f"System {'/'.join(system())}, graphics backends to try: {', '.join(choices)}")
    ref = args.ref or (latest_llama_release() if args.update else LLAMA_PIN)
    engine = None
    for backend in choices:
        # a ready-made engine first (no tools needed), else build it if the tools are there
        engine = None if args.build else download(backend)
        if engine is None and not build_tools(backend):
            engine = build(backend, ref, args.portable)
        if engine is not None:
            break
        say(f"{backend}: no ready-made engine, and the build needs {', '.join(build_tools(backend))}.")
    if engine is None:
        raise SystemExit("No engine possible – see engine/README.md (Building).")
    if not works(engine):
        raise SystemExit(1)
    if args.zip:
        with zipfile.ZipFile(args.zip, "w", zipfile.ZIP_DEFLATED) as z:
            for item in sorted(BIN.iterdir()):
                z.write(item, f"netview-engine/{item.name}")
        say(f"packed: {args.zip}")
    say(f"done: {engine}")
    say(f"start: {engine} --port 11436   (options: engine/README.md)")
    if args.run is not None:
        os.execv(str(engine), [str(engine), *args.run])


if __name__ == "__main__":
    main()
