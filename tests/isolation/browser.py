"""Browser checks for the Relay trial. Adapt selectors for other generated layouts."""
import secrets
import sys

from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, "/input/checks")
from relayCheck import serve, base


def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 940})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base, wait_until="networkidle")

    def sign_in(name):
        secret = secrets.token_hex(12)
        for prefix, action in [("reg", "register"), ("login", "login")]:
            page.fill("#" + prefix + "-user", name)
            page.fill("#" + prefix + "-pass", secret)
            with page.expect_response(base + "/api/" + action) as response:
                page.click("#btn-" + action)
            assert response.value.ok
        expect(page.locator("#app-section")).to_be_visible()

    sign_in("tech" + str(width))
    title = "Inspect coolant pump"
    page.fill("#ticket-title", title)
    page.select_option("#ticket-priority", "high")
    page.click("#btn-create")
    queue = page.locator("#ticket-list")
    expect(queue).to_contain_text(title)
    expect(queue).to_contain_text("high")
    page.fill("#search-filter", "cylinder")
    expect(page.locator("#ticket-count")).to_have_text("0 tickets")
    expect(queue).not_to_contain_text(title)
    page.fill("#search-filter", "pump")
    queue.get_by_role("button", name="View").click()
    page.get_by_role("button", name="Advance to working").click()
    history = page.locator("#detail-history")
    expect(history).to_contain_text("working")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"Overflow at {width}"
    # Only synthetic fixture data. Never write into a mounted host folder.
    page.screenshot(path=f"/tmp/relay-{width}.png", full_page=True)
    page.get_by_role("button", name="Advance to closed").click()
    expect(history).to_contain_text("closed")
    page.click("#btn-logout")
    expect(page.locator("#auth-section")).to_be_visible()
    sign_in("second" + str(width))
    expect(page.locator("#ticket-count")).to_have_text("0 tickets")
    expect(page.locator("#detail-section")).to_be_hidden()
    expect(page.locator("#app-section")).not_to_contain_text(title)
    assert not errors, errors
    page.close()


with serve(), sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium-headless-shell", args=["--disable-dev-shm-usage"])
    try:
        for width in [390, 768, 1440]:
            exercise(browser, width)
    finally:
        browser.close()
