"""GPSTorner iPhone helper (no Xcode needed).

Talks JSON lines on stdin/stdout with the GPSTorner bridge. Uses the open-source pymobiledevice3
library (GPL-3.0, installed separately from PyPI at the user's request) to reach Apple's own
developer service for location simulation (com.apple.instruments ... LocationSimulation) – the same
service Xcode uses. Requirements on the iPhone: trusted this computer, Developer Mode on.
On iOS 17+ the connection uses pymobiledevice3's no-root userspace tunnel and auto-mounts the
personalized Developer Disk Image (downloaded by pymobiledevice3 from its public repository).

Requests:  {"id": 1, "op": "version" | "list" | "set" | "clear" | "reveal", "udid": "...", "lat": 0, "lng": 0}
Responses: {"id": 1, "ok": true, ...} or {"id": 1, "ok": false, "code": "...", "error": "..."}
"""
import asyncio
import json
import sys
import traceback


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


try:
    import pymobiledevice3
    from pymobiledevice3 import usbmux
    from pymobiledevice3.lockdown import create_using_usbmux
    from pymobiledevice3.services.amfi import AmfiService
    from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
    from pymobiledevice3.services.dvt.instruments.location_simulation import LocationSimulation
    from pymobiledevice3.services.mobile_image_mounter import auto_mount
    from pymobiledevice3.exceptions import AlreadyMountedError
    try:
        from importlib.metadata import version as _v
        PMD3_VERSION = _v("pymobiledevice3")
    except Exception:  # pragma: no cover
        PMD3_VERSION = getattr(pymobiledevice3, "__version__", "unknown")
except Exception as e:  # library missing or broken – report and keep answering
    IMPORT_ERROR = f"{type(e).__name__}: {e}"
    PMD3_VERSION = None
else:
    IMPORT_ERROR = None


def classify(e):
    name, msg = type(e).__name__, str(e)
    low = (name + " " + msg).lower()
    if "developermode" in low or "developer mode" in low:
        return "developer-mode", "Developer Mode is off: Settings → Privacy & Security → Developer Mode → On, restart, confirm."
    if "passwordrequired" in low or "locked" in low:
        return "locked", "Unlock the iPhone and keep it unlocked, then try again."
    if "pairingdialog" in low or "userdenied" in low or "pairing" in low or "notpaired" in low:
        return "trust", "Unlock the iPhone and tap “Trust This Computer”, then try again."
    if "nodeviceconnected" in low or "connectionfailed" in low or "notconnected" in low:
        return "disconnected", "iPhone not reachable – check the cable."
    return "error", f"{name}: {msg}"[:400]


class Session:
    """One open location-simulation channel per device. The simulated location stays active only
    while the channel is open, so it is kept open between updates."""

    def __init__(self, udid):
        self.udid = udid
        self.lockdown = None
        self.tunnel = None
        self.stack = None
        self.sim = None

    async def open(self):
        from contextlib import AsyncExitStack
        self.lockdown = await create_using_usbmux(serial=self.udid)
        provider = self.lockdown
        major = int(str(self.lockdown.product_version).split(".")[0] or 0)
        if major >= 17:
            # iOS 17+: developer services live behind an RSD tunnel (no-root userspace tunnel)
            from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
            self.tunnel = UserspaceRsdTunnel(serial=self.udid)
            provider = await self.tunnel.aopen()
        try:
            # mounts Apple's (personalized) Developer Disk Image if it is not mounted yet
            await auto_mount(provider)
        except AlreadyMountedError:
            pass
        self.stack = AsyncExitStack()
        dvt = await self.stack.enter_async_context(DvtProvider(provider))
        self.sim = await self.stack.enter_async_context(LocationSimulation(dvt))

    async def set(self, lat, lng):
        if self.sim is None:
            await self.open()
        await self.sim.set(lat, lng)

    async def close(self, clear=True):
        try:
            if clear and self.sim is not None:
                # "stopLocationSimulation" is fire-and-forget (no reply). Closing the channel right
                # after it can drop the message, leaving the iPhone on the simulated spot. Send it
                # twice with pauses so iOS surely processes it before the channel goes away.
                for _ in range(2):
                    await self.sim.clear()
                    await asyncio.sleep(0.8)
        finally:
            if self.stack is not None:
                try:
                    await self.stack.aclose()
                except Exception:
                    pass
            if self.tunnel is not None:
                try:
                    await self.tunnel.aclose()
                except Exception:
                    pass
            if self.lockdown is not None:
                try:
                    await self.lockdown.close()
                except Exception:
                    pass
            self.sim = self.stack = self.tunnel = self.lockdown = None


SESSIONS = {}


async def list_devices():
    result = []
    for dev in await usbmux.list_devices():
        entry = {"udid": dev.serial, "connection": "usb" if dev.connection_type == "USB" else "network",
                 "name": "iPhone", "model": "", "version": "", "state": "connected", "detail": None}
        try:
            lockdown = await asyncio.wait_for(
                create_using_usbmux(serial=dev.serial, autopair=False, connection_type=dev.connection_type), 10)
            try:
                info = lockdown.short_info
                entry.update(name=info.get("DeviceName") or "iPhone", model=lockdown.display_name or info.get("ProductType") or "",
                             version=info.get("ProductVersion") or "")
                if not lockdown.paired:
                    entry.update(state="permission-required", detail="Unlock the iPhone and tap “Trust This Computer”.")
                elif lockdown.has_developer_mode and not await asyncio.wait_for(lockdown.get_developer_mode_status(), 10):
                    entry.update(state="permission-required",
                                 detail="Turn on Developer Mode: Settings → Privacy & Security → Developer Mode → On, restart, confirm.")
            finally:
                await lockdown.close()
        except asyncio.TimeoutError:
            entry.update(state="permission-required", detail="iPhone is not answering – unlock it and keep the cable connected.")
        except Exception as e:  # not trusted yet, locked, …
            traceback.print_exc(file=sys.stderr)
            code, msg = classify(e)
            entry.update(state="permission-required" if code in ("trust", "locked", "developer-mode") else "error", detail=msg)
        if entry["udid"] in SESSIONS:
            entry["active"] = True
        result.append(entry)
    # usbmux lists a device once per connection type – keep USB when both exist
    seen = {}
    for e in result:
        if e["udid"] not in seen or e["connection"] == "usb":
            seen[e["udid"]] = e
    return list(seen.values())


async def diag():
    """Raw view for the diagnostics report: what usbmuxd sees and what lockdown says per device."""
    import os
    import platform
    rep = {"python": sys.version.split()[0], "platform": platform.platform(), "pymobiledevice3": PMD3_VERSION,
           "usbmuxdSocket": os.path.exists("/var/run/usbmuxd") if sys.platform != "win32" else None, "usbmux": [], "lockdown": []}
    try:
        devs = await usbmux.list_devices()
        rep["usbmux"] = [{"serial": d.serial, "connection": d.connection_type} for d in devs]
    except Exception as e:
        rep["usbmuxError"] = f"{type(e).__name__}: {e}"
        rep["usbmuxTrace"] = traceback.format_exc()[-1500:]
        return rep
    for d in devs:
        item = {"serial": d.serial}
        try:
            lockdown = await create_using_usbmux(serial=d.serial, autopair=False, connection_type=d.connection_type)
            try:
                item.update(paired=lockdown.paired, info=lockdown.short_info)
                try:
                    item["developerMode"] = (await lockdown.get_developer_mode_status()) if lockdown.has_developer_mode else None
                except Exception as e:
                    item["developerModeError"] = f"{type(e).__name__}: {e}"
            finally:
                await lockdown.close()
        except Exception as e:
            item["error"] = f"{type(e).__name__}: {e}"
            item["trace"] = traceback.format_exc()[-1500:]
        rep["lockdown"].append(item)
    return rep


async def handle(req):
    op = req.get("op")
    if op == "version":
        return {"pymobiledevice3": PMD3_VERSION, "python": sys.version.split()[0], "importError": IMPORT_ERROR}
    if IMPORT_ERROR:
        raise RuntimeError(f"pymobiledevice3 not available: {IMPORT_ERROR}")
    if op == "diag":
        return await diag()
    if op == "list":
        try:
            return {"devices": await list_devices()}
        except Exception as e:
            if "usbmux" in (type(e).__name__ + str(e)).lower():
                if sys.platform == "darwin":
                    return {"devices": [], "note": "Apple device service (usbmuxd) not reachable – restart the Mac and try again."}
                return {"devices": [], "note": "Apple device service (usbmuxd) not available. On Windows install “Apple Devices” from the Microsoft Store."}
            raise
    udid = str(req.get("udid", ""))
    if not udid or len(udid) > 64 or not all(c.isalnum() or c == "-" for c in udid):
        raise ValueError("invalid udid")
    if op == "set":
        lat, lng = float(req["lat"]), float(req["lng"])
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise ValueError("invalid coordinates")
        s = SESSIONS.get(udid) or Session(udid)
        SESSIONS[udid] = s
        try:
            await s.set(lat, lng)
        except Exception:
            SESSIONS.pop(udid, None)
            await s.close(clear=False)
            raise
        return {}
    if op == "clear":
        s = SESSIONS.pop(udid, None)
        if s is not None:
            await s.close(clear=True)
        else:  # nothing open in this process – open a channel just to clear
            s = Session(udid)
            try:
                await s.open()
            finally:
                await s.close(clear=True)
        return {}
    if op == "reveal":
        lockdown = await create_using_usbmux(serial=udid)
        try:
            await AmfiService(lockdown).reveal_developer_mode_option_in_ui()
        finally:
            await lockdown.close()
        return {}
    raise ValueError(f"unknown op {op!r}")


async def main():
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    out({"ready": True, "pymobiledevice3": PMD3_VERSION, "importError": IMPORT_ERROR})
    while True:
        line = await reader.readline()
        if not line:
            break
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id")
        try:
            res = await handle(req)
            out({"id": rid, "ok": True, **res})
        except Exception as e:
            code, msg = classify(e)
            traceback.print_exc(file=sys.stderr)
            sys.stderr.flush()
            out({"id": rid, "ok": False, "code": code, "error": msg})
    # bridge closed the pipe: never leave a device on a simulated location
    for s in list(SESSIONS.values()):
        try:
            await s.close(clear=True)
        except Exception:
            pass


if __name__ == "__main__":
    asyncio.run(main())
