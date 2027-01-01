"""Check a Lode Android App Bundle before signing or uploading it."""
import argparse
import hashlib
import os
from pathlib import Path
import struct
import subprocess
import xml.etree.ElementTree as ET
import zipfile


def require(condition, message):
    if not condition:
        raise SystemExit(message)


parser = argparse.ArgumentParser()
parser.add_argument("bundle", type=Path)
parser.add_argument("bundletool", type=Path)
parser.add_argument("--version", default="1.6.3")
parser.add_argument("--upload-cert", help="Expected upload certificate SHA-256 after signing")
args = parser.parse_args()
require(hashlib.sha256(args.bundletool.read_bytes()).hexdigest() ==
        "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29",
        "Expected Google's bundletool-all-1.18.3.jar")
java = Path(os.environ["JAVA_HOME"]) / "bin"


def tool(command, *options):
    return subprocess.check_output([str(java / "java"), "-jar", str(args.bundletool),
                                    command, *options, f"--bundle={args.bundle}"])


tool("validate")
manifest = ET.fromstring(tool("dump", "manifest"))
android = "{http://schemas.android.com/apk/res/android}"
version = args.version
major, minor, patch = map(int, version.split("."))
code = major * 1000000 + minor * 1000 + patch
require(manifest.get("package") == "app.lode.mobile" and
        manifest.get(android + "versionName") == version and
        manifest.get(android + "versionCode") == str(code), "Unexpected Lode identity/version")
require(int(manifest.find("uses-sdk").get(android + "targetSdkVersion")) >= 36, "Old target SDK")
require(manifest.find("application").get(android + "debuggable", "false") == "false", "Debug build")
print("Permissions:", sorted(p.get(android + "name") for p in manifest.findall("uses-permission")))
require(b"PAGE_ALIGNMENT_16K" in tool("dump", "config"), "Missing 16 KB bundle alignment")
with zipfile.ZipFile(args.bundle) as archive:
    abis = set()
    for name in archive.namelist():
        if not name.endswith(".so"):
            continue
        abis.add(name.split("/")[-2])
        data = archive.read(name)
        require(data[:6] == b"\x7fELF\x02\x01", f"Expected little-endian ELF64: {name}")
        offset, = struct.unpack_from("<Q", data, 32)
        size, count = struct.unpack_from("<HH", data, 54)
        for i in range(count):
            segment, _, start, addr, _, _, _, alignment = struct.unpack_from("<II6Q", data, offset + i * size)
            if segment == 1:
                require(alignment >= 16384 and (addr - start) % 16384 == 0, f"Misaligned: {name}")
    require(abis == {"arm64-v8a", "x86_64"}, f"Unexpected architectures: {abis}")
if args.upload_cert:
    opts = ["-J-Duser.language=en", "-J-Duser.country=US"]
    verified = subprocess.check_output([str(java / "jarsigner"), *opts, "-verify", str(args.bundle)])
    require(b"jar verified." in verified and b"unsigned entries" not in verified, "Incomplete signature")
    cert = subprocess.check_output([str(java / "keytool"), *opts, "-printcert", "-jarfile", str(args.bundle)])
    fingerprint = cert.decode().split("SHA256:", 1)[1].splitlines()[0].strip().replace(":", "").lower()
    require(fingerprint == args.upload_cert.replace(":", "").lower(), "Wrong upload key")
print(f"Lode {version} ({code}) OK", "signature verified" if args.upload_cert else "signature not checked")
print(hashlib.sha256(args.bundle.read_bytes()).hexdigest(), args.bundle.name)
