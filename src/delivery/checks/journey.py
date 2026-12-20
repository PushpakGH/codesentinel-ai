"""Host-owned Playwright actions. Never evaluate scripts or selectors from a proposal."""
import hashlib
import json
from pathlib import Path
import secrets
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect

spec = json.loads(Path('/input/checks/journey.json').read_text())

class JourneyFailure(Exception):
    """Only host-written explanations may enter the repair prompt."""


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
        if "react" in asset:
            name = asset["react"]
            if name not in loaded:
                raise AssertionError("Registry component never rendered")
            continue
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


def exercise(page, width, loaded, restart=None):
    page.set_default_timeout(6000)
    token = secrets.token_hex(5)
    title = "Study " + token
    note = "Observation " + token
    stage = None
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
            if not event.value.ok:
                raise JourneyFailure(action + " returned HTTP " + str(event.value.status))
        expect(control("logout")).to_be_visible()

    def layout():
        if not page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"):
            raise JourneyFailure("Horizontal overflow. Check responsive CSS, grids, header and navigation.")
        if not page.evaluate("""[...document.querySelectorAll('[data-cs]')].every(el=>{
            const rect=el.getBoundingClientRect()
            return !rect.width || (rect.right <= innerWidth+1 && rect.left >= -1)
        })"""):
            raise JourneyFailure("Clipped journey controls. Check responsive CSS.")
        for asset in spec["components"]:
            name = asset.get("react")
            if not name:
                continue
            widget = page.locator('[data-cs-kit="' + name + '"]:visible').first
            if not widget.count():
                continue
            rect = widget.bounding_box()
            assert rect and rect["width"] >= 40 and rect["height"] >= 12
            if name == "stage-tabs" and name not in loaded:
                tabs = widget.get_by_role("tab")
                assert tabs.count() >= 2
                selected = widget.locator('[aria-selected="true"]').inner_text()
                target = tabs.first if tabs.first.inner_text() != selected else tabs.nth(1)
                target.press("Enter")
                expect(target).to_have_attribute("aria-selected", "true")
                widget.get_by_role("tab", name=selected, exact=True).click()
            if name == "stage-progress":
                expect(widget.get_by_role("progressbar")).to_be_visible()
                expect(widget.locator('[aria-current="step"]')).to_be_visible()
            if name == "field-panorama":
                expect(widget.locator("svg")).to_be_visible()
            loaded[name] = True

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
                if restart and width == 390:
                    restart(title)
                page.reload(wait_until="load")
                expect(control("list")).to_be_visible()
                expect(control("list")).to_contain_text(title)
            elif active == "open-detail":
                collection = page.url
                control("open").filter(has_text=title).first.click()
                expect(control("detail")).to_contain_text(title)
                detail = page.url
                assert urlsplit(detail).path != urlsplit(collection).path
                assert urlsplit(detail).netloc == urlsplit(collection).netloc
            elif active == "advance-stage":
                track = control("detail").get_by_role("progressbar")
                expect(track).to_be_visible()
                before = track.get_attribute("aria-valuenow")
                expect(track).not_to_have_attribute("aria-disabled", "true")
                control("advance").click()
                expect(track).not_to_have_attribute("aria-valuenow", before)
                stage = track.get_attribute("aria-valuenow")
                if not before or not stage or float(stage) <= float(before):
                    raise JourneyFailure("Advancing must increase the rendered stage progress")
            elif active == "save-note":
                control("note").fill(note)
                control("save-note").click()
                expect(control("note")).to_have_value("")
                expect(control("detail")).to_contain_text(note)
            elif active == "reload-detail":
                page.reload(wait_until="load")
                expect(control("detail")).to_contain_text(title)
                assert page.url == detail
                if stage:
                    expect(control("detail").get_by_role("progressbar")).to_have_attribute("aria-valuenow", stage)
                if "save-note" in spec["steps"]:
                    expect(control("detail")).to_contain_text(note)
            elif active == "back-to-list":
                control("back").click()
                expect(control("list")).to_contain_text(title)
                assert page.url == collection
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
                if "open-detail" in spec["steps"]:
                    page.goto(detail, wait_until="load")
                    expect(control("logout").first).to_be_visible()
                    expect(page.locator('[data-cs="denied"],[data-cs="list"]')).to_be_visible()
                    assert title not in page.locator("body").text_content()
                    assert note not in page.locator("body").text_content()
            else:
                raise AssertionError("Unexpected journey action")
            layout()
        if "logout" not in spec["steps"]:
            capture()
    except Exception as exc:
        # Playwright action logs may contain randomly generated credentials.
        location = [f.lineno for f in traceback.extract_tb(exc.__traceback__) if f.filename == __file__][-1]
        reason = str(exc) if isinstance(exc, JourneyFailure) else type(exc).__name__
        raise AssertionError(f"Journey step {active} failed at {width}px ({reason}, check line {location})") from None
