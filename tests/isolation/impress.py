"""Host-owned checks for the Impress trial. Run only in the isolated toolchain."""
from concurrent.futures import ThreadPoolExecutor
import secrets
import sys
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, "/input/checks")
import relayCheck as api

api.base = "http://127.0.0.1:8187"
jobs = "/api/jobs"
alice, bob = [{"username": secrets.token_hex(6), "password": secrets.token_hex(16)} for _ in range(2)]
order = {"title": "Low Tide", "quantity": 24, "motif": "tide"}

with api.serve():
    api.call("GET", jobs, expect=(401,))
    for user in (alice, bob):
        api.call("POST", "/api/register", body=user, expect=(201,))
    api.call("POST", "/api/register", body=alice, expect=(409,))
    owner, other = api.login(alice), api.login(bob)
    for invalid in [{"quantity": 501}, {"quantity": True}, {"motif": "wrong"}, {"title": " "}]:
        api.call("POST", jobs, owner, {**order, **invalid}, (400,))
    _, job, _ = api.call("POST", jobs, owner, order, (201,))
    assert job["stage"] == "Draft" and job["version"] == 1
    item = jobs + "/" + str(job["id"])
    advance, history = item + "/advance", item + "/history"
    assert api.call("GET", jobs, other)[1] == []
    api.call("GET", history, other, expect=(404,))
    api.call("POST", advance, other, {"version": 1}, (404,))
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: api.call("POST", advance, owner, {"version": 1}, (200, 409))[0], range(2)))
        assert sorted(results) == [200, 409]
    api.call("POST", "/api/logout", owner)
    api.call("GET", jobs, owner, expect=(401,))

with api.serve():
    owner = api.login(alice)
    saved = api.call("GET", jobs, owner)[1]
    assert len(saved) == 1 and saved[0]["id"] == job["id"] and saved[0]["stage"] == "Proof"
    assert all(saved[0][key] == value for key, value in order.items())
    api.call("POST", advance, owner, {"version": 1}, (409,))
    api.call("POST", advance, owner, {"version": 2})
    api.call("POST", advance, owner, {"version": 3}, (409,))
    assert [r["stage"] for r in api.call("GET", history, owner)[1]] == ["Draft", "Proof", "Printed"]
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/chromium-headless-shell", args=["--disable-dev-shm-usage"])
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.set_default_timeout(6000)
        assert page.request.post(api.base + "/api/login", data=alice).ok
        page.goto(api.base)
        expect(page.locator('[data-cs="list"]')).to_contain_text("Low Tide")
        for name, motif, copies in [("Field Notes", "grove", "36"), ("Red Shift", "orbit", "18"),
                                    ("Stillwater", "tide", "48")]:
            page.locator('[data-cs="title"]').fill(name)
            page.locator("#motif").select_option(motif)
            page.locator("#qty").fill(copies)
            page.locator('[data-cs="create"]').click()
            expect(page.locator("#detail-print")).to_have_attribute("caption", name)
            expect(page.locator("#detail-print")).to_have_attribute("motif", motif)
            expect(page.locator("#slip-info")).to_contain_text(copies)
        page.locator("#btn-advance").click()
        expect(page.locator("#detail-track")).to_have_attribute("current", "1")
        page.locator("#btn-history").click()
        expect(page.locator("#history-list li")).to_have_text(["Draft", "Proof"])
        page.locator("#btn-history").click()
        bar = page.locator("cs-filter-bar")
        bar.get_by_role("button", name="Proof", exact=True).press("Enter")
        expect(page.locator(".job-item")).to_have_count(1)
        expect(page.locator(".job-item")).to_contain_text("Stillwater")
        bar.get_by_role("button", name="All", exact=True).click()
        expect(page.locator(".job-item")).to_have_count(4)
        for width in (390, 768, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.screenshot(path=f"/tmp/impress-{width}.jpg", quality=88, full_page=True)
        browser.close()
