import asyncio, fcntl, glob, json, os, struct, subprocess, time
import decky

# Z, RZ, HAT2Y, HAT2X, GAS, BRAKE
AXES = {2: "Left", 5: "Right", 0x14: "Right", 0x15: "Left", 9: "Right", 10: "Left"}
FILE = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "calibration.json")

def ioc(direction, nr, size):
    return (direction << 30) | (size << 16) | (ord("E") << 8) | nr

def read(fd, nr, size):
    buf = bytearray(size)
    fcntl.ioctl(fd, ioc(2, nr, size), buf)
    return buf

def absinfo(fd, axis):  # [value, min, max, fuzz, flat, resolution]
    return list(struct.unpack("6i", read(fd, 0x40 + axis, 24)))

def set_range(path, axis, lo, hi):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        info = absinfo(fd, axis)
        info[1], info[2] = lo, hi
        fcntl.ioctl(fd, ioc(1, 0xC0 + axis, 24), struct.pack("6i", *info))
    finally:
        os.close(fd)

def scan():
    found = []
    for path in glob.glob("/dev/input/event*") + glob.glob("/dev/inputplumber/sources/event*"):
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        except OSError:
            continue
        try:
            bits = int.from_bytes(read(fd, 0x23, 8), "little")
            name = read(fd, 0x06, 256).split(b"\0")[0].decode(errors="replace")
            _, vid, pid, _ = struct.unpack("4H", read(fd, 0x02, 8))
            if vid == 0x28de:  # Steam's virtual pads
                continue
            for axis, label in AXES.items():
                if not bits >> axis & 1:
                    continue
                # Z/RZ are triggers only if the right stick lives on RX
                if axis in (2, 5) and not bits >> 3 & 1:
                    continue
                v = absinfo(fd, axis)
                found.append({"key": f"{vid:04x}:{pid:04x}:{name}:{axis}", "path": path,
                              "axis": axis, "label": f"{label} trigger", "device": name,
                              "value": v[0], "min": v[1], "max": v[2]})
        except OSError:
            pass
        finally:
            os.close(fd)
    return found

def load():
    try:
        with open(FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}

def save(data):
    with open(FILE + ".tmp", "w") as f:
        json.dump(data, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(FILE + ".tmp", FILE)

def find(key):
    for a in scan():
        if a["key"] == key:
            return a
    raise RuntimeError("Controller disconnected")

def text(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return "?"

def inspect(path):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        name = read(fd, 0x06, 256).split(b"\0")[0].decode(errors="replace")
        bus, vid, pid, _ = struct.unpack("4H", read(fd, 0x02, 8))
        bits = int.from_bytes(read(fd, 0x23, 8), "little")
        lines = [f"{path} {name!r} bus={bus:04x} id={vid:04x}:{pid:04x}"]
        for axis in range(64):
            if bits >> axis & 1:
                v = absinfo(fd, axis)
                lines.append(f"  abs 0x{axis:02x} value={v[0]} min={v[1]} max={v[2]}")
        return lines
    finally:
        os.close(fd)

def report(reason):
    out = [f"Trigger Calibrate report: {reason}",
           f"Device: {text('/sys/class/dmi/id/product_name')}",
           f"Kernel: {os.uname().release}", "", "Detected triggers:"]
    try:
        out += [f"  {a['label']} axis={a['axis']} value={a['value']} range={a['min']}..{a['max']} {a['path']}" for a in scan()] or ["  none"]
    except Exception as e:
        out.append(f"  scan error: {e!r}")
    out += ["", "Input devices:"]
    for path in sorted(glob.glob("/dev/input/event*") + glob.glob("/dev/inputplumber/sources/event*")):
        try:
            out += inspect(path)
        except OSError as e:
            out.append(f"{path} error: {e!r}")
    out += ["", "HID devices:"]
    for path in sorted(glob.glob("/sys/class/hidraw/*/device/uevent")):
        keep = [l for l in text(path).splitlines() if l.startswith(("HID_ID", "HID_NAME", "DRIVER"))]
        out.append("  " + " ".join(keep))
    folder = os.path.join(decky.DECKY_USER_HOME, "Downloads")
    os.makedirs(folder, exist_ok=True)
    file = os.path.join(folder, time.strftime("trigger-report-%Y%m%d-%H%M%S.txt"))
    with open(file, "w") as f:
        f.write("\n".join(out) + "\n")
    os.chmod(file, 0o644)
    decky.logger.info("\n".join(out))
    return file

class Plugin:
    async def list_triggers(self):
        saved = load()
        return [{**a, "saved": a["key"] in saved} for a in scan()]

    async def sample(self, key: str, seconds: float):
        a = find(key)
        fd = os.open(a["path"], os.O_RDONLY | os.O_NONBLOCK)
        values, end = [], time.monotonic() + seconds
        try:
            while time.monotonic() < end:
                values.append(absinfo(fd, a["axis"])[0])
                await asyncio.sleep(0.01)
        finally:
            os.close(fd)
        values.sort()
        return {"high": values[-1], "median": values[len(values) // 2]}

    async def apply(self, key: str, rest: int, full: int):
        a, data = find(key), load()
        original = data.get(key, {}).get("original", [a["min"], a["max"]])
        span = original[1] - original[0]
        if full - rest < span * 0.5:
            return {"ok": False, "msg": "The pull covered less than half the range. Pull all the way and hold."}
        margin = max(1, round(span * 0.02))
        lo, hi = rest + margin, full - margin
        set_range(a["path"], a["axis"], lo, hi)
        data[key] = {"original": original, "range": [lo, hi]}
        save(data)
        return {"ok": True, "msg": f"Saved range {lo} to {hi}."}

    async def reset(self, key: str):
        a, data = find(key), load()
        if key in data:
            set_range(a["path"], a["axis"], *data[key]["original"])
            del data[key]
            save(data)
        return "Restored original range"

    async def reload_input(self):
        def ctl(*args):
            return subprocess.run(["systemctl", *args, "inputplumber"], capture_output=True,
                                  text=True, env={**os.environ, "LD_LIBRARY_PATH": ""})
        if ctl("is-active").returncode:
            return {"ok": False, "msg": "InputPlumber isn't running, so nothing was restarted."}
        r = ctl("restart")
        await asyncio.sleep(2)
        if r.returncode or ctl("is-active").returncode:
            return {"ok": False, "msg": r.stderr.strip() or "InputPlumber didn't come back. Reboot the device."}
        return {"ok": True, "msg": "InputPlumber restarted. Now restart Steam."}

    async def make_report(self, reason: str):
        return report(reason)

    async def _keep_applied(self):
        restarts = 0
        while True:
            try:
                data = load()
                changed = present = False
                for a in scan():
                    want = data.get(a["key"], {}).get("range")
                    if want:
                        present = True
                        if want != [a["min"], a["max"]]:
                            set_range(a["path"], a["axis"], *want)
                            changed = True
                # InputPlumber only reads ranges when it opens a device
                if changed and restarts < 3:
                    restarts += 1
                    result = await Plugin.reload_input(self)
                    decky.logger.info(f"reapplied calibration: {result['msg']}")
                elif present and not changed:
                    restarts = 0
            except Exception as e:
                decky.logger.warning(f"reapply failed: {e}")
            await asyncio.sleep(5)

    async def _main(self):
        os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
        self.task = asyncio.create_task(self._keep_applied())

    async def _unload(self):
        self.task.cancel()
