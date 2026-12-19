"""Independent domain checks for the Harbor trial after automatic checks."""
import concurrent.futures
import secrets
import sqlite3
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, "/input/checks")
import relayCheck as api

api.base = "http://127.0.0.1:8173"
catalog = "/api/equipment"
bookings = "/api/bookings"


def account(name):
    return {"username": name, "password": secrets.token_hex(15)}


def exercise_api():
    people = [account("shore"), account("ocean")]
    with api.serve():
        for route in (catalog, bookings):
            api.call("GET", route, expect=(401,))
        for user in people:
            api.call("POST", "/api/register", body=user, expect=(201,))
        api.call("POST", "/api/register", body=people[0], expect=(409,))
        api.call("POST", "/api/login", body=account("shore"), expect=(401,))
        sessions = [api.login(user) for user in people]
        items = api.call("GET", catalog, sessions[0])[1]
        assert len({item["id"] for item in items}) >= 4
        assert all(item["available"] is True for item in items)
        target = items[0]["id"]
        api.call("POST", bookings, sessions[0], {"equipment_id": 9999999}, (404,))
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            futures = [pool.submit(api.call, "POST", bookings, cookie,
                       {"equipment_id": target, "owner_id": 9999999}, (201, 409)) for cookie in sessions]
            results = [f.result() for f in futures]
        assert sorted(r[0] for r in results) == [201, 409], "Exactly one person can reserve the unit"
        win = next(i for i, r in enumerate(results) if r[0] == 201)
        owner, other = sessions[win], sessions[1-win]
        record = results[win][1]
        assert record["status"] == "active" and record["equipment_id"] == target
        path = bookings + "/" + str(record["id"])
        assert api.call("GET", bookings, other)[1] == []
        assert len(api.call("GET", bookings, owner)[1]) == 1
        assert next(row for row in api.call("GET", catalog, other)[1] if row["id"] == target)["available"] is False
        api.call("GET", path + "/history", other, expect=(404,))
        api.call("POST", path + "/cancel", other, {}, (404,))
        api.call("POST", "/api/logout", owner, {})
        api.call("GET", bookings, owner, expect=(401,))
    with api.serve():
        current = api.login(people[win])
        assert api.call("GET", bookings, current)[1][0]["status"] == "active"
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            futures = [pool.submit(api.call, "POST", path + "/cancel", current, {}, (200, 409)) for _ in range(2)]
            assert sorted(f.result()[0] for f in futures) == [200, 409], "Only one cancellation may win"
        api.call("POST", path + "/cancel", current, {}, (409,))
    with api.serve():
        current = api.login(people[win])
        assert [r["status"] for r in api.call("GET", path + "/history", current)[1]] == ["active", "cancelled"]
        assert api.call("GET", bookings, current)[1][0]["status"] == "cancelled"
        assert all(row["available"] is True for row in api.call("GET", catalog, current)[1])
    assert Path("harbor.db").is_file()
    with sqlite3.connect("file:harbor.db?mode=ro", uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    return items[0]["name"]


def exercise_page(browser, width, name):
    page = browser.new_page(viewport={"width": width, "height": 950})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(api.base, wait_until="load")
    expect(page.locator("#username")).to_be_visible()

    def enter(username):
        values = account(username)
        for action in ("register", "login"):
            form = page.locator("form#" + action)
            for field in ("username", "password"):
                if form.count():
                    form.get_by_label(field.capitalize(), exact=True).fill(values[field])
                else:
                    page.fill("#" + field, values[field])
            with page.expect_response(api.base + "/api/" + action) as response:
                if form.count():
                    form.get_by_role("button").click()
                else:
                    page.click("#" + action)
            assert response.value.ok
        expect(page.locator("#catalog")).to_contain_text(name)

    enter("crew" + str(width))
    page.fill("#search", "no-instrument-like-this")
    expect(page.locator("#catalog")).not_to_contain_text(name)
    page.fill("#search", name)
    page.locator("#catalog").get_by_role("button", name="Reserve", exact=True).first.click()
    mine = page.locator("#bookings")
    expect(mine).to_contain_text(name)
    page.fill("#search", "")
    expect(page.locator("#catalog").get_by_role("button", name="Reserve", exact=True).nth(3)).to_be_visible()
    expect(page.locator("#catalog").get_by_role("button", name="Reserve", exact=True).last).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"Overflow at {width}"
    assert page.evaluate("""Array.from(document.querySelectorAll("button")).every(b =>
        !b.offsetWidth || b.getBoundingClientRect().right <= innerWidth + 1)"""), f"Clipped buttons at {width}"
    page.screenshot(path=f"/tmp/harbor-{width}.png", full_page=True)
    page.on("dialog", lambda dialog: dialog.accept())
    mine.get_by_role("button", name="Cancel", exact=True).click()
    expect(mine).to_contain_text("cancelled", ignore_case=True)
    mine.get_by_role("button", name="History", exact=True).click()
    history = page.locator("#history")
    for status in ("active", "cancelled"):
        expect(history).to_contain_text(status, ignore_case=True)
    page.keyboard.press("Escape")
    page.click("#logout")
    enter("visitor" + str(width))
    expect(mine).not_to_contain_text(name)
    if history.is_visible():
        expect(history).not_to_contain_text("cancelled", ignore_case=True)
    assert not history.count() or "cancelled" not in history.text_content().lower(), "A previous account's history remains in the DOM"
    assert not errors, errors
    page.close()


instrument = exercise_api()
with api.serve(), sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium-headless-shell", args=["--disable-dev-shm-usage"])
    try:
        for width in (390, 768, 1440):
            exercise_page(browser, width, instrument)
    finally:
        browser.close()
