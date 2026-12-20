"""Find the service's loopback listener inside an offline Linux container."""
import http.client
from pathlib import Path
import subprocess
import sys
import time


def listeners():
    ports = set()
    for line in Path("/proc/net/tcp").read_text().splitlines()[1:]:
        fields = line.split()
        host, port = fields[1].split(":")
        if fields[3] == "0A" and host in ("00000000", "0100007F"):
            ports.add(int(port, 16))
    return ports


def wait_for_home(process, previous):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Web server exited during startup")
        ports = listeners() - previous
        if len(ports) > 1:
            raise RuntimeError("Multiple listeners require an explicit profile")
        if ports:
            port = ports.pop()
            client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            try:
                client.request("GET", "/")
                result = client.getresponse()
                if result.status != 200 or b"<html" not in result.read(65536).lower():
                    raise AssertionError(f"Expected HTML at /, got HTTP {result.status}")
                return f"http://127.0.0.1:{port}/"
            except OSError:
                pass
            finally:
                client.close()
        time.sleep(.1)
    raise RuntimeError("No HTTP server on IPv4 loopback")


def inspect_page(url):
    from playwright.sync_api import sync_playwright
    journey = None
    if Path("/input/checks/journey.json").is_file():
        sys.path.insert(0, "/input/checks")
        import journey
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium-headless-shell",
                                             args=["--disable-dev-shm-usage"])
        try:
            for width in (390, 768, 1440):
                page = browser.new_page(viewport={"width": width, "height": 900})
                errors = []
                loaded = journey.observe(page) if journey else {}
                page.on("pageerror", lambda err: errors.append(str(err)[:300]))
                page.on("response", lambda response: errors.append(str(response.status))
                        if response.status >= 400 and response.request.resource_type in
                        ("script", "stylesheet", "document") else None)
                # A live dashboard can poll forever. Wait for rendered content,
                # then two paint frames rather than waiting for zero network IO.
                page.goto(url, wait_until="load", timeout=10000)
                page.wait_for_function("document.body && document.body.innerText.trim().length > 0", timeout=5000)
                page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"Horizontal overflow at {width}px"
                if journey:
                    journey.exercise(page, width, loaded)
                assert not errors, f"Browser errors at {width}px: {errors[:3]}"
                page.close()
        finally:
            browser.close()


baseline = listeners()
command = ["-I", "-m", "http.server", "0", "--bind", "127.0.0.1"] if sys.argv[1] == "static" else [sys.argv[1]]
service = subprocess.Popen([sys.executable, *command])
try:
    home = wait_for_home(service, baseline)
    if "browser" in sys.argv[2:]:
        inspect_page(home)
    if service.poll() is not None:
        raise RuntimeError("Service exited after initial request")
finally:
    service.terminate()
    try:
        service.wait(3)
    except subprocess.TimeoutExpired:
        service.kill()
        service.wait()
