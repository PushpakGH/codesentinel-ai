"""Host-owned Playwright actions. Never evaluate scripts or selectors from a proposal."""
import hashlib
import json
from pathlib import Path
import secrets
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect

spec = json.loads(Path('/input/checks/journey.json').read_text())


def observe(page):
    loaded = {}
    paths = {entry['path'] for entry in spec['components']}

    def record(request):
        path = urlsplit(request.url).path
        if path in paths and request.resource_type == "script":
            response = request.response()
            if response and response.status == 200:
                # The response body may no longer exist after a navigation.
                loaded[path] = hashlib.sha256(response.body()).hexdigest()

    page.on("requestfinished", record)
    return loaded


def verify_components(page, loaded):
    for asset in spec["components"]:
        tag = asset["tag"]
        element = page.locator(tag + ":visible").first
        expect(element).to_be_visible()
        page.wait_for_function("""tag => [...document.querySelectorAll(tag)].some(el => {
            const box = el.getBoundingClientRect()
            const ctor = customElements.get(tag)
            return ctor && el instanceof ctor && box.width > 16 && box.height > 8 &&
                el.shadowRoot && Array.from(el.shadowRoot.children).some(child =>
                  child.getBoundingClientRect().width > 0 && child.getBoundingClientRect().height > 0)
        })""", arg=tag, timeout=4000)
        if loaded.get(asset['path']) != asset['digest']:
            raise AssertionError("Missing or substituted registry script " + tag)
        if tag == 'cs-filter-bar':
            buttons = element.get_by_role("button")
            assert buttons.count() >= 2, "Filter needs at least two options"
            previous = element.locator('[aria-pressed="true"]').inner_text()
            target = buttons.first if buttons.first.inner_text() != previous else buttons.nth(1)
            target.press("Enter")
            expect(target).to_have_attribute("aria-pressed", "true")
            element.get_by_role("button", name=previous, exact=True).click()
        if tag == "cs-stage-track":
            expect(element.locator('[aria-current="step"]')).to_be_visible()


def exercise(page, width, loaded):
    page.set_default_timeout(6000)
    token = secrets.token_hex(5)
    title = "Study " + token
    active = "start"

    def control(name):
        return page.locator('[data-cs="' + name + '"]')

    def authenticate(username):
        password = "Test9!" + secrets.token_hex(9)
        for action in ("register", "login"):
            control("username").fill(username)
            control("password").fill(password)
            with page.expect_response(lambda r: r.request.method == "POST") as event:
                control(action).click()
            assert event.value.ok, "Authentication failed"
        expect(control("logout")).to_be_visible()

    def layout():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "Horizontal overflow"
        assert page.evaluate("""[...document.querySelectorAll('[data-cs]')].every(el=>{
            const rect=el.getBoundingClientRect()
            return !rect.width || (rect.right <= innerWidth+1 && rect.left >= -1)
        })"""), "Clipped journey controls"

    def capture():
        # A bounded viewport of synthetic data for local review before save.
        page.screenshot(path=f"/tmp/journey-{width}.jpg", quality=78)

    try:
        for active in spec["steps"]:
            if active == "register-login":
                authenticate("a" + token)
            elif active == "create-record":
                control("title").fill(title)
                control("create").click()
                expect(control("list")).to_contain_text(title)
            elif active == "filter-records":
                control("search").fill("missing-" + token)
                expect(control("list")).not_to_contain_text(title)
                control("search").fill(token)
                expect(control("list")).to_contain_text(title)
                control("search").fill("")
            elif active == "reload-record":
                page.reload(wait_until="load")
                expect(control("list")).to_be_visible()
                expect(control("list")).to_contain_text(title)
            elif active == "render-components":
                verify_components(page, loaded)
            elif active == "logout":
                layout()
                capture()
                control("logout").click()
                expect(control("login")).to_be_visible()
                assert title not in page.locator("body").text_content(), "Private data retained on logout"
            elif active == "switch-owner":
                authenticate("b" + token)
                # Prove that the second account actually loads usable data.
                second = "Proof " + token
                control("title").fill(second)
                control("create").click()
                for reload in (False, True):
                    if reload:
                        page.reload(wait_until="load")
                    expect(control("logout")).to_be_visible()
                    expect(control("list")).to_contain_text(second)
                    assert title not in page.locator("body").text_content(), "Previous owner data retained"
            else:
                raise AssertionError("Unexpected journey action")
            layout()
        if "logout" not in spec["steps"]:
            capture()
    except Exception as exc:
        # Playwright action logs may contain randomly generated credentials.
        location = [f.lineno for f in traceback.extract_tb(exc.__traceback__) if f.filename == __file__][-1]
        raise AssertionError(f"Journey step {active} failed at {width}px ({type(exc).__name__}, check line {location})") from None
