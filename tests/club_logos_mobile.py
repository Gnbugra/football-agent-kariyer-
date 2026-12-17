"""Validate the deployed-format HTML on the modular server's origin."""
import os
import re
import sys

from playwright.sync_api import expect, sync_playwright


def check_logos(page, artifact):
    url = "http://127.0.0.1:3000/logo-bundle-test"
    page.route(url, lambda route: route.fulfill(path=artifact, content_type="text/html"))
    page.goto(url)
    expect(page.locator("#advance")).to_be_enabled(timeout=15000)
    page.get_by_role("link", name="Kulüpler", exact=True).tap()
    for name in ("Galatasaray", "Arsenal", "Barcelona"):
        page.locator("#filter").fill(name)
        card = page.locator("article.club").filter(has=page.get_by_role("button", name=name, exact=True))
        image = card.locator(".crest img")
        expect(image).to_have_attribute("src", re.compile(r"^data:image/png;base64,"))
        image.scroll_into_view_if_needed()
        assert image.evaluate("async image => { await image.decode(); return image.naturalWidth > 0; }")
        card.get_by_role("button", name=name, exact=True).tap()
        expect(page.locator("#player-title")).to_have_text(name)
        assert page.locator("#player-dialog .crest img").evaluate("async image => { await image.decode(); return image.naturalWidth > 0; }")
        page.get_by_role("button", name="Kapat", exact=True).tap()
    page.locator("#filter").fill("Zonguldak")
    card = page.locator("article.club").filter(has=page.get_by_role("button", name="Zonguldak", exact=True))
    expect(card.locator(".crest")).to_have_text("ZO")
    expect(card.locator("img")).to_have_count(0)
    page.get_by_role("link", name="Ligler", exact=True).tap()
    assert page.locator(".standings .crest img").first.evaluate("async image => { await image.decode(); return image.naturalWidth > 0; }")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        for engine, device in (("chromium", "Pixel 7"), ("webkit", "iPhone 13")):
            path = os.environ.get("CHROMIUM_PATH") if engine == "chromium" else None
            browser = getattr(playwright, engine).launch(executable_path=path)
            try:
                page = browser.new_page(**playwright.devices[device])
                check_logos(page, sys.argv[1])
                print(f"{engine} / {device}: passed", flush=True)
            finally:
                browser.close()
