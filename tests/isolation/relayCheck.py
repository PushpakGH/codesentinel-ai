"""Independent assertions, run from a read-only directory in a disposable container."""
import concurrent.futures
import json
import secrets
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from contextlib import contextmanager

base = "http://127.0.0.1:8080"
tickets = "/api/tickets"


@contextmanager
def serve():
    server = subprocess.Popen([sys.executable, "server.py"])
    try:
        for _ in range(60):
            if server.poll() is not None:
                raise RuntimeError("server.py exited during startup")
            try:
                with urllib.request.urlopen(base + "/", timeout=2) as page:
                    assert b"<html" in page.read().lower(), "GET / must serve index.html"
                break
            except urllib.error.HTTPError as exc:
                raise AssertionError(f"GET / returned {exc.code}. Serve index.html at /") from exc
            except OSError:
                time.sleep(.1)
        else:
            raise AssertionError("No response from the application on port 8080")
        yield
    finally:
        server.terminate()
        try:
            server.wait(3)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()


def call(method, route, cookie="", body=None, expect=(200,)):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(base + route, data=data, method=method,
        headers={"Cookie": cookie, "Content-Type": "application/json"})
    try:
        result = urllib.request.urlopen(request, timeout=5)
    except urllib.error.HTTPError as exc:
        result = exc
    with result:
        assert result.status in expect, f"{method} {route} expected {expect}, got {result.status}"
        return result.status, json.load(result), result.headers.get("Set-Cookie", "")


def login(credentials):
    _, _, header = call("POST", "/api/login", body=credentials)
    assert "httponly" in header.lower() and "samesite=strict" in header.lower(), "Cookie protections missing"
    return header.split(";")[0]


def api():
    alice = {"username": "alexa", "password": secrets.token_hex(16)}
    bob = {"username": "bobby", "password": secrets.token_hex(16)}
    with serve():
        call("GET", tickets, expect=(401,))
        for user in [alice, bob]:
            call("POST", "/api/register", body=user, expect=(200, 201))
        call("POST", "/api/login", body={**alice, "password": "unrelated"}, expect=(401,))
        owner, other = login(alice), login(bob)
        for invalid in [{"title": " ", "priority": "low"}, {"title": "bad", "priority": "urgent"}]:
            call("POST", tickets, owner, invalid, (400,))
        _, record, _ = call("POST", tickets, owner,
            {"title": "Inspect pump", "priority": "high", "owner_id": 2}, (201,))
        assert record["status"] == "open" and record["version"] == 1
        item = tickets + "/" + str(record["id"])
        history = item + "/history"
        assert call("GET", tickets, other)[1] == []
        assert len(call("GET", tickets, owner)[1]) == 1
        call("GET", history, other, expect=(404,))
        working = {"version": 1, "status": "working"}
        call("PATCH", item, other, working, (404,))
        call("PATCH", item, owner, {"version": 1, "status": "closed"}, (409,))
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            futures = [pool.submit(call, "PATCH", item, owner, working, (200, 409)) for _ in range(2)]
            assert sorted(f.result()[0] for f in futures) == [200, 409], "Only one concurrent transition may win"
        _, saved, _ = call("PATCH", item, owner, {"version": 2, "status": "closed"})
        assert saved["title"] == record["title"] and saved["priority"] == record["priority"], "PATCH must return the complete ticket"
        call("POST", "/api/logout", owner, {})
        call("GET", tickets, owner, expect=(401,))
    with serve():
        current = login(alice)
        assert [row["status"] for row in call("GET", history, current)[1]] == ["open", "working", "closed"]
        assert call("GET", tickets, current)[1][0]["version"] == 3
        assert call("GET", tickets, login(bob))[1] == []
    with sqlite3.connect("relay.db") as con:
        assert con.execute("pragma integrity_check").fetchone()[0] == "ok"
        assert con.execute("select count(*) from tickets where status='closed' and version=3").fetchone()[0] == 1
    # Generated test suites must preserve data from the existing application.
    from pathlib import Path
    suite = Path("test_server.py")
    if suite.exists():
        db = Path("relay.db")
        before = db.read_bytes()
        subprocess.run([sys.executable, str(suite)], timeout=15, check=True)
        assert db.exists() and db.read_bytes() == before, "Test suite changed the live database"
    print("Ownership, invalid data, stale write, logout, persistence and history passed.")


if __name__ == "__main__":
    api()
