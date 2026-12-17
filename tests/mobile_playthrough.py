"""Run against the web server with python3 tests/mobile_playthrough.py."""
import argparse
import os

from playwright.sync_api import expect, sync_playwright


SAVE_KEY = "football-agent-career-v1"


def check_mobile(page, base_url):
    errors = []
    page.context.set_default_timeout(10000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    context = page.context

    def reopen():
        nonlocal page
        page.close()
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base_url)
        expect(page.locator("#advance")).to_be_enabled()

    page.goto(base_url)
    expect(page.locator("#advance")).to_be_enabled()
    page.locator(".settings summary").tap()
    page.locator("#dataset").select_option("Players25")
    page.once("dialog", lambda prompt: prompt.accept())
    page.locator("#restart").tap()
    expect(page.locator("#status")).to_contain_text("2025 · Hafta 1")
    reopen()
    expect(page.locator("#status")).to_contain_text("2025 · Hafta 1")

    # Load a deterministic career at a week where a chaired match and an offer
    # are available. The match decisions and transfer are performed by touch.
    page.evaluate("""async key => {
      const {newCareer, leagueSeason, profile} = await import('./engine.mjs');
      const world = await fetch('./world.json').then(response => response.json());
      const career = newCareer('Players2', 20);
      career.week = 25;
      const player = world.Players2.find(player => player.id === 70700);
      career.players[player.id] = {...profile(career, player), signed: true, trust: 125};
      const [{home}] = leagueSeason(world, 13, career.year, career.week, career, true).fixtures;
      career.holdings[home.id] = 5100;
      localStorage.setItem(key, JSON.stringify(career));
    }""", SAVE_KEY)
    page.reload()
    page.get_by_role("link", name="Ligler", exact=True).tap()
    page.get_by_role("button", name="Maçı yönet", exact=True).tap()
    expect(page.locator("#live-clock")).not_to_have_text("0′")
    page.locator("#managed-pause").tap()
    minute = page.locator("#live-clock").inner_text()
    club_name = page.locator("#live-score .entity-link").first.inner_text()
    page.locator("#live-score .entity-link").first.tap()
    expect(page.locator("#player-title")).to_have_text(club_name)
    roster = page.locator("#player-dialog details").filter(has=page.get_by_text("Kadro", exact=True)).first
    roster.locator("summary").tap()
    player_name = roster.locator(".entity-link").first.inner_text()
    roster.locator(".entity-link").first.tap()
    expect(page.locator("#player-title")).to_have_text(player_name)
    page.get_by_role("button", name="Kapat", exact=True).tap()
    expect(page.locator("#player-title")).to_have_text(club_name)
    page.get_by_role("button", name="Kapat", exact=True).tap()
    expect(page.locator("#live-clock")).to_have_text(minute)
    expect(page.locator("#status")).to_contain_text("Hafta 25")
    page.locator("#managed-tactic").select_option("attack")
    page.get_by_role("button", name="Taktiği uygula").tap()
    page.locator("#managed-change").tap()
    expect(page.locator("#managed-changes")).to_have_text("4 oyuncu değişikliği kaldı")
    reopen()
    expect(page.get_by_role("heading", name="Maç yönetimi")).to_be_visible(timeout=5000)
    expect(page.locator("#live-clock")).to_have_text(minute)
    expect(page.locator("#managed-tactic")).to_have_value("attack")
    expect(page.locator("#managed-changes")).to_have_text("4 oyuncu değişikliği kaldı")
    page.get_by_role("button", name="Devam et", exact=True).tap()
    expect(page.locator("#live-clock")).not_to_have_text(minute)
    page.get_by_role("button", name="Maçı tamamla", exact=True).tap()
    expect(page.locator("#status")).to_contain_text("Hafta 26")
    page.get_by_role("button", name="Kapat", exact=True).tap()

    page.get_by_role("link", name="Portföyüm", exact=True).tap()
    page.get_by_role("button", name="Francisco Petrasso", exact=True).tap()
    offer = page.get_by_role("button", name="Kabul et", exact=True).first
    buyer = int(offer.get_attribute("data-id"))
    offer.tap()
    expect(page.locator(".dialog-status").first).to_have_text("İşlem tamamlandı.")
    reopen()
    expect(page.locator("#status")).to_contain_text("Hafta 26")
    saved = page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)
    assert len([match for match in saved["systems"]["competitions"]["lineups"]["13"]
                if match["week"] == 25 and match["home"] == 3148]) == 1
    assert saved["players"]["70700"]["club"] == buyer
    assert len([deal for deal in saved["systems"]["transfers"] if deal["pid"] == 70700]) == 1
    page.goto(base_url + "#news")
    transfers = page.locator("section").filter(has=page.get_by_role("heading", name="Son transferler"))
    transfers.get_by_role("button", name="Francisco Petrasso", exact=True).tap()
    expect(page.locator("#player-title")).to_have_text("Francisco Petrasso")
    page.locator("#player-dialog .club-title .entity-link").tap()
    expect(page.locator("#player-dialog h2")).not_to_have_text("Francisco Petrasso")
    page.get_by_role("button", name="Kapat", exact=True).tap()
    expect(page.locator("#player-title")).to_have_text("Francisco Petrasso")
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:3000/")
    parser.add_argument("--browser", choices=("chromium", "webkit"))
    args = parser.parse_args()
    with sync_playwright() as playwright:
        for engine, device in (("chromium", "Pixel 7"), ("webkit", "iPhone 13")):
            if args.browser and args.browser != engine:
                continue
            path = os.environ.get("CHROMIUM_PATH") if engine == "chromium" else None
            browser = getattr(playwright, engine).launch(executable_path=path)
            try:
                context = browser.new_context(**playwright.devices[device])
                check_mobile(context.new_page(), args.url)
                print(f"{engine} / {device}: passed", flush=True)
            finally:
                browser.close()
